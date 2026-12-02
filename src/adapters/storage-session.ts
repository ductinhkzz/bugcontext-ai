import type {
  AnnotatedScreenshot,
  CaptureSession,
  DiagnosticsEntry,
  ElementRef,
  EventBatch,
  ExtensionSettings,
  Result,
  SessionState,
} from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import { parseCaptureSession } from "@/contracts/runtime-validators";
import { applyEventBatch, selectLruEvictionTarget } from "@/domain/session-reducer";
import {
  ACTIVE_TAB_KEY,
  createSessionStorageReader,
  getDefaultSessionArea,
  PICKER_STATE_PREFIX,
  pendingCaptureStorageKey,
  pickerStateStorageKey,
  SESSION_KEY_PREFIX,
  sessionStorageKey,
  TAB_ERROR_PREFIX,
  tabErrorStorageKey,
  type PickerStateNotice,
  type SessionStorageAreaLike,
  type SessionStorageReader,
  type TabErrorNotice,
} from "./storage-session-reader";

export {
  ACTIVE_TAB_KEY,
  PICKER_STATE_PREFIX,
  pendingCaptureStorageKey,
  pickerStateStorageKey,
  SESSION_KEY_PREFIX,
  sessionStorageKey,
  TAB_ERROR_PREFIX,
  tabErrorStorageKey,
  type PickerStateNotice,
  type SessionStorageAreaLike,
  type TabErrorNotice,
};

export const SOFT_QUOTA_CEILING_BYTES = Math.floor(8.5 * 1024 * 1024);

export interface SessionStorageAdapter extends SessionStorageReader {
  saveSession: (session: CaptureSession) => Promise<Result<void, BugContextError>>;
  appendBatch: (
    tabId: number,
    batch: EventBatch,
    settings: ExtensionSettings,
  ) => Promise<Result<CaptureSession | null, BugContextError>>;
  setState: (
    tabId: number,
    state: SessionState,
    diagnostic?: DiagnosticsEntry,
  ) => Promise<Result<CaptureSession | null, BugContextError>>;
  setSelectedElement: (
    tabId: number,
    element: ElementRef,
  ) => Promise<Result<CaptureSession | null, BugContextError>>;
  saveScreenshot: (
    tabId: number,
    screenshot: AnnotatedScreenshot,
  ) => Promise<Result<CaptureSession | null, BugContextError>>;
  clearSession: (tabId: number) => Promise<Result<void, BugContextError>>;
}

function isQuotaError(error: unknown): boolean {
  const msg = unknownToErrorMessage(error).toLowerCase();
  return msg.includes("quota") || msg.includes("quota_bytes");
}

function estimateTotalSessionBytes(allEntries: Record<string, unknown>): number {
  let total = 0;
  for (const [k, v] of Object.entries(allEntries)) {
    if (k.startsWith(SESSION_KEY_PREFIX)) {
      total += JSON.stringify(v).length;
    }
  }
  return total;
}

function trimOldestFromSession(session: CaptureSession): CaptureSession {
  const steps = [...session.steps];
  const networkFailures = [...session.networkFailures];
  const consoleIssues = [...session.consoleIssues];
  let dropped = 0;

  const removeCount = Math.max(1, Math.ceil(steps.length * 0.25));
  if (steps.length > 0) {
    const removed = steps.splice(0, removeCount);
    dropped += removed.length;
  } else if (networkFailures.length > 0) {
    networkFailures.shift();
    dropped += 1;
  } else if (consoleIssues.length > 0) {
    consoleIssues.shift();
    dropped += 1;
  }

  return {
    ...session,
    steps,
    networkFailures,
    consoleIssues,
    health: {
      ...session.health,
      eventsDropped: session.health.eventsDropped + dropped,
      quotaEvictions: session.health.quotaEvictions + 1,
    },
  };
}

export function createSessionStorageAdapter(
  storageArea: SessionStorageAreaLike = getDefaultSessionArea(),
): SessionStorageAdapter {
  const reader = createSessionStorageReader(storageArea);
  const tabMutexes = new Map<number, Promise<unknown>>();

  const withTabMutex = <T>(tabId: number, fn: () => Promise<T>): Promise<T> => {
    const prev = tabMutexes.get(tabId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    tabMutexes.set(tabId, next);
    void next.finally(() => {
      if (tabMutexes.get(tabId) === next) {
        tabMutexes.delete(tabId);
      }
    });
    return next;
  };

  const readAllSessions = async (): Promise<{
    sessions: CaptureSession[];
    rawAll: Record<string, unknown>;
  }> => {
    const rawAll = await storageArea.get(null);
    const sessions: CaptureSession[] = [];
    for (const [k, v] of Object.entries(rawAll)) {
      if (k.startsWith(SESSION_KEY_PREFIX)) {
        const parsed = parseCaptureSession(v);
        if (parsed.ok) {
          sessions.push(parsed.data);
        }
      }
    }
    return { sessions, rawAll };
  };

  const saveSessionWithQuotaGuard = async (
    session: CaptureSession,
  ): Promise<Result<void, BugContextError>> => {
    const key = sessionStorageKey(session.tabId);
    let candidate = session;

    try {
      const activeTabId = await reader.getActiveTabId();
      const { sessions, rawAll } = await readAllSessions();
      const simulatedAll: Record<string, unknown> = { ...rawAll, [key]: candidate };

      if (estimateTotalSessionBytes(simulatedAll) > SOFT_QUOTA_CEILING_BYTES) {
        let currentSessions = sessions.filter((s) => s.tabId !== candidate.tabId);
        let evictedAny = false;

        while (
          estimateTotalSessionBytes(simulatedAll) > SOFT_QUOTA_CEILING_BYTES &&
          currentSessions.length > 0
        ) {
          const victim = selectLruEvictionTarget(currentSessions, activeTabId ?? candidate.tabId);
          if (!victim) break;
          const victimKey = sessionStorageKey(victim.tabId);
          delete simulatedAll[victimKey];
          await storageArea.remove(victimKey);
          currentSessions = currentSessions.filter((s) => s.tabId !== victim.tabId);
          evictedAny = true;
        }

        if (evictedAny) {
          candidate = {
            ...candidate,
            health: {
              ...candidate.health,
              quotaEvictions: candidate.health.quotaEvictions + 1,
            },
          };
          simulatedAll[key] = candidate;
        }

        let guard = 0;
        while (
          estimateTotalSessionBytes(simulatedAll) > SOFT_QUOTA_CEILING_BYTES &&
          guard < 8 &&
          candidate.steps.length +
            candidate.networkFailures.length +
            candidate.consoleIssues.length >
            0
        ) {
          candidate = trimOldestFromSession(candidate);
          simulatedAll[key] = candidate;
          guard += 1;
        }
      }

      try {
        await storageArea.set({ [key]: candidate });
        return ok(undefined);
      } catch (writeErr) {
        if (!isQuotaError(writeErr)) {
          throw writeErr;
        }
        const refreshed = await readAllSessions();
        const victim = selectLruEvictionTarget(refreshed.sessions, activeTabId ?? candidate.tabId);
        if (victim) {
          await storageArea.remove(sessionStorageKey(victim.tabId));
        }
        candidate = trimOldestFromSession(candidate);
        await storageArea.set({ [key]: candidate });
        return ok(undefined);
      }
    } catch (error) {
      return err(
        new BugContextError({
          code: isQuotaError(error) ? "QUOTA_EXCEEDED" : "STORAGE_CORRUPT",
          context: "adapter",
          message: `Failed saving session ${session.tabId}: ${unknownToErrorMessage(error)}`,
        }),
      );
    }
  };

  const updateSession = (
    tabId: number,
    updater: (prev: CaptureSession) => CaptureSession,
  ): Promise<Result<CaptureSession | null, BugContextError>> =>
    withTabMutex(tabId, async () => {
      const res = await reader.getSession(tabId);
      if (!res.ok) return res;
      if (!res.value) return ok(null);
      const updated = updater(res.value);
      const saveRes = await saveSessionWithQuotaGuard(updated);
      if (!saveRes.ok) return saveRes;
      return ok(updated);
    });

  return {
    getSession: reader.getSession,
    getActiveTabId: reader.getActiveTabId,
    setActiveTabId: reader.setActiveTabId,
    setTabError: reader.setTabError,
    getTabError: reader.getTabError,
    setPickerState: reader.setPickerState,
    getPickerState: reader.getPickerState,

    saveSession: (session) => withTabMutex(session.tabId, () => saveSessionWithQuotaGuard(session)),

    appendBatch: (tabId, batch, settings) =>
      withTabMutex(tabId, async () => {
        const res = await reader.getSession(tabId);
        if (!res.ok) return res;
        if (!res.value || res.value.sessionId !== batch.sessionId) {
          return ok(null);
        }
        if (res.value.state !== "ARMED") {
          return ok(res.value);
        }
        const updated = applyEventBatch(res.value, batch, settings);
        const saveRes = await saveSessionWithQuotaGuard(updated);
        if (!saveRes.ok) return saveRes;
        return ok(updated);
      }),

    setState: (tabId, state, diagnostic) =>
      updateSession(tabId, (prev) => {
        const recentErrors = diagnostic
          ? [...prev.health.recentErrors, diagnostic].slice(-20)
          : prev.health.recentErrors;
        return {
          ...prev,
          state,
          lastActivityAt: Date.now(),
          health: {
            ...prev.health,
            recentErrors,
          },
        };
      }),

    setSelectedElement: (tabId, element) =>
      updateSession(tabId, (prev) => ({
        ...prev,
        selectedElement: element,
        lastActivityAt: Date.now(),
      })),

    saveScreenshot: (tabId, screenshot) =>
      updateSession(tabId, (prev) => ({
        ...prev,
        screenshot,
        lastActivityAt: Date.now(),
      })),

    clearSession: (tabId) =>
      withTabMutex(tabId, async () => {
        try {
          await storageArea.remove([
            sessionStorageKey(tabId),
            tabErrorStorageKey(tabId),
            pickerStateStorageKey(tabId),
            pendingCaptureStorageKey(tabId),
          ]);
          return ok(undefined);
        } catch (error) {
          return err(
            new BugContextError({
              code: "STORAGE_CORRUPT",
              context: "adapter",
              message: `Failed clearing session ${tabId}: ${unknownToErrorMessage(error)}`,
            }),
          );
        }
      }),
  };
}
