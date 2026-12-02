import type { CaptureErrorCode, CaptureSession, Result } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import { isCaptureErrorCode, parseCaptureSession } from "@/contracts/runtime-validators";

export const SESSION_KEY_PREFIX = "session:";
export const ACTIVE_TAB_KEY = "activeTabId";
export const TAB_ERROR_PREFIX = "tabError:";
export const PICKER_STATE_PREFIX = "pickerState:";
export const PENDING_CAPTURE_PREFIX = "pendingCapture:";

export interface SessionStorageAreaLike {
  get: (keys?: string | string[] | null) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string | string[]) => Promise<void>;
}

export interface TabErrorNotice {
  readonly code: CaptureErrorCode;
  readonly message: string;
  readonly at: number;
}

export interface PickerStateNotice {
  readonly active: boolean;
  readonly reason: "started" | "picked" | "cancelled";
  readonly updatedAt: number;
}

export interface SessionStorageReader {
  getSession: (tabId: number) => Promise<Result<CaptureSession | null, BugContextError>>;
  getActiveTabId: () => Promise<number | undefined>;
  setActiveTabId: (tabId: number) => Promise<void>;
  setTabError: (tabId: number, notice: TabErrorNotice | null) => Promise<void>;
  getTabError: (tabId: number) => Promise<TabErrorNotice | null>;
  setPickerState: (tabId: number, state: PickerStateNotice | null) => Promise<void>;
}

export function sessionStorageKey(tabId: number): string {
  return `${SESSION_KEY_PREFIX}${tabId}`;
}

export function tabErrorStorageKey(tabId: number): string {
  return `${TAB_ERROR_PREFIX}${tabId}`;
}

export function pickerStateStorageKey(tabId: number): string {
  return `${PICKER_STATE_PREFIX}${tabId}`;
}

export function pendingCaptureStorageKey(tabId: number): string {
  return `${PENDING_CAPTURE_PREFIX}${tabId}`;
}

export function getDefaultSessionArea(): SessionStorageAreaLike {
  return chrome.storage.session;
}

export async function readPickerState(
  tabId: number,
  storageArea: SessionStorageAreaLike = getDefaultSessionArea(),
): Promise<PickerStateNotice | null> {
  const key = pickerStateStorageKey(tabId);
  const data = await storageArea.get(key);
  const raw = data[key];
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const reason = rec["reason"];
  if (
    typeof rec["active"] === "boolean" &&
    (reason === "started" || reason === "picked" || reason === "cancelled") &&
    typeof rec["updatedAt"] === "number"
  ) {
    return { active: rec["active"], reason, updatedAt: rec["updatedAt"] };
  }
  return null;
}

/**
 * Lightweight read/notice adapter for Side Panel without write/LRU reducer dependencies.
 */
export function createSessionStorageReader(
  storageArea: SessionStorageAreaLike = getDefaultSessionArea(),
): SessionStorageReader {
  const setOrRemove = (key: string, val: unknown): Promise<void> =>
    val === null ? storageArea.remove(key) : storageArea.set({ [key]: val });

  const readRecord = async (key: string): Promise<Record<string, unknown> | null> => {
    const data = await storageArea.get(key);
    const raw = data[key];
    return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null;
  };

  return {
    getSession: async (tabId: number): Promise<Result<CaptureSession | null, BugContextError>> => {
      try {
        const key = sessionStorageKey(tabId);
        const data = await storageArea.get(key);
        const raw = data[key];
        if (raw === undefined) {
          return ok(null);
        }
        const parsed = parseCaptureSession(raw);
        if (!parsed.ok) {
          await storageArea.remove(key);
          return err(
            new BugContextError({
              code: "STORAGE_CORRUPT",
              context: "adapter",
              message: `Corrupt session ${tabId}.`,
              causeDetail: parsed.message,
            }),
          );
        }
        return ok(parsed.data);
      } catch (error) {
        return err(
          new BugContextError({
            code: "STORAGE_CORRUPT",
            context: "adapter",
            message: `Read session ${tabId}: ${unknownToErrorMessage(error)}`,
          }),
        );
      }
    },

    getActiveTabId: async (): Promise<number | undefined> => {
      const data = await storageArea.get(ACTIVE_TAB_KEY);
      const val = data[ACTIVE_TAB_KEY];
      return typeof val === "number" && Number.isInteger(val) && val >= 0 ? val : undefined;
    },

    setActiveTabId: async (tabId: number): Promise<void> => {
      await storageArea.set({ [ACTIVE_TAB_KEY]: tabId });
    },

    setTabError: (tabId, notice) => setOrRemove(tabErrorStorageKey(tabId), notice),

    getTabError: async (tabId: number): Promise<TabErrorNotice | null> => {
      const raw = await readRecord(tabErrorStorageKey(tabId));
      if (
        raw &&
        isCaptureErrorCode(raw["code"]) &&
        typeof raw["message"] === "string" &&
        typeof raw["at"] === "number"
      ) {
        return { code: raw["code"], message: raw["message"], at: raw["at"] };
      }
      return null;
    },

    setPickerState: (tabId, state) => setOrRemove(pickerStateStorageKey(tabId), state),
  };
}
