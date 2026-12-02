import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createAnnotationStorageAdapter } from "@/adapters/annotation-storage";
import { annotateScreenshot, prepareScreenshotBase } from "@/adapters/screenshot-annotator";
import {
  createSessionStorageReader,
  pendingCaptureStorageKey,
  pickerStateStorageKey,
  readPickerState,
  sessionStorageKey,
  tabErrorStorageKey,
  type PickerStateNotice,
} from "@/adapters/storage-session-reader";
import type {
  AnnotatedScreenshot,
  BgResponse,
  CaptureErrorCode,
  CaptureSession,
  PanelToBgMessage,
  RawCaptureResult,
} from "@/contracts";
import { parseBgResponse, parseCaptureSession } from "@/contracts/runtime-validators";

export interface UseCaptureSessionResult {
  readonly activeTabId: number | undefined;
  readonly session: CaptureSession | null;
  readonly restrictedReason: boolean;
  readonly tabErrorCode: CaptureErrorCode | null;
  readonly isArming: boolean;
  readonly isPicking: boolean;
  readonly isCapturing: boolean;
  readonly startPicker: () => Promise<void>;
  readonly cancelPicker: () => Promise<void>;
  readonly captureScreenshot: () => Promise<{ ok: boolean; errorCode?: string }>;
  readonly saveFlattenedScreenshot: (screenshot: AnnotatedScreenshot) => Promise<void>;
  readonly clearTabError: () => Promise<void>;
  readonly stopSession: () => Promise<void>;
  readonly scheduleClearWithUndo: (onClearTriggered: () => void) => void;
  readonly undoClear: () => void;
  readonly clearImmediately: () => Promise<void>;
}

function sendPanelMessage(msg: PanelToBgMessage): Promise<BgResponse> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (raw) => {
      if (chrome.runtime.lastError) {
        resolve({
          ok: false,
          code: "CAPTURE_FAILED",
          message: chrome.runtime.lastError.message ?? "Background unavailable",
        });
        return;
      }
      const parsed = parseBgResponse(raw);
      if (parsed) {
        resolve(parsed);
      } else {
        resolve({
          ok: false,
          code: "CAPTURE_FAILED",
          message: "Invalid background response",
        });
      }
    });
  });
}

export function useCaptureSession(): UseCaptureSessionResult {
  const storage = useMemo(() => createSessionStorageReader(), []);
  const annotationStorage = useMemo(() => createAnnotationStorageAdapter(), []);
  const [activeTabId, setActiveTabId] = useState<number | undefined>(undefined);
  const [session, setSession] = useState<CaptureSession | null>(null);
  const [restrictedReason, setRestrictedReason] = useState(false);
  const [tabErrorCode, setTabErrorCode] = useState<CaptureErrorCode | null>(null);
  const [isArming, setIsArming] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);

  const activeTabIdRef = useRef<number | undefined>(undefined);
  const pendingUndoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoSnapshotRef = useRef<CaptureSession | null>(null);

  useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);

  const persistScreenshotBase = useCallback(
    async (tabId: number, rawCapture: RawCaptureResult, capturedAt: number): Promise<void> => {
      const sessRes = await storage.getSession(tabId);
      const sessionId = sessRes.ok ? sessRes.value?.sessionId : undefined;
      if (!sessionId) return;
      await annotationStorage.clearTabAnnotations(tabId);
      const baseRes = await prepareScreenshotBase(rawCapture, sessionId, capturedAt);
      if (baseRes.ok) {
        await annotationStorage.saveScreenshotBase(tabId, baseRes.value);
      }
    },
    [annotationStorage, storage],
  );

  const processPendingCapture = useCallback(
    async (tabId: number, rawCapture: RawCaptureResult): Promise<void> => {
      await chrome.storage.session.remove(pendingCaptureStorageKey(tabId));
      const annotated = await annotateScreenshot(rawCapture);
      if (!annotated.ok) return;
      await persistScreenshotBase(tabId, rawCapture, annotated.value.capturedAt);
      await sendPanelMessage({
        type: "SAVE_SCREENSHOT",
        tabId,
        screenshot: annotated.value,
      });
      setSession((prev) => (prev ? { ...prev, screenshot: annotated.value } : prev));
    },
    [persistScreenshotBase],
  );

  const loadForTab = useCallback(
    async (tabId: number): Promise<void> => {
      const pendingKey = pendingCaptureStorageKey(tabId);
      const [sessRes, tabErr, pickerState, pendingData] = await Promise.all([
        storage.getSession(tabId),
        storage.getTabError(tabId),
        readPickerState(tabId),
        chrome.storage.session.get(pendingKey),
      ]);
      setRestrictedReason(tabErr?.code === "RESTRICTED_PAGE");
      setTabErrorCode(tabErr?.code ?? null);
      setIsPicking(Boolean(pickerState?.active));
      if (sessRes.ok) {
        setSession(sessRes.value);
      } else {
        setSession(null);
      }
      const pending = pendingData[pendingKey] as RawCaptureResult | undefined;
      if (pending && typeof pending.dataUrl === "string") {
        void processPendingCapture(tabId, pending);
      }
    },
    [processPendingCapture, storage],
  );

  const refreshActiveTab = useCallback(async (): Promise<void> => {
    const status = await sendPanelMessage({ type: "GET_ACTIVE_TAB_STATUS" });
    if (status.ok && status.activeTabId !== undefined) {
      setActiveTabId(status.activeTabId);
      await loadForTab(status.activeTabId);
      if (status.restrictedReason === "RESTRICTED_PAGE") {
        setRestrictedReason(true);
      }
    }
  }, [loadForTab]);

  useEffect(() => {
    void refreshActiveTab();

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ): void => {
      if (areaName !== "session") return;

      const activeChange = changes["activeTabId"];
      if (activeChange && typeof activeChange.newValue === "number") {
        const nextTabId = activeChange.newValue;
        activeTabIdRef.current = nextTabId;
        setActiveTabId(nextTabId);
        void loadForTab(nextTabId);
        return;
      }

      const currentTabId = activeTabIdRef.current;
      if (currentTabId === undefined) return;
      const key = sessionStorageKey(currentTabId);
      const errKey = tabErrorStorageKey(currentTabId);
      const pickerKey = pickerStateStorageKey(currentTabId);
      const pendingKey = pendingCaptureStorageKey(currentTabId);

      if (changes[pendingKey]?.newValue) {
        const pending = changes[pendingKey].newValue as RawCaptureResult;
        if (typeof pending.dataUrl === "string") {
          void processPendingCapture(currentTabId, pending);
        }
      }

      if (changes[errKey]) {
        const nextErr = changes[errKey].newValue as { code?: CaptureErrorCode } | undefined;
        setRestrictedReason(nextErr?.code === "RESTRICTED_PAGE");
        setTabErrorCode(nextErr?.code ?? null);
      }

      if (changes[pickerKey]) {
        const nextPicker = changes[pickerKey].newValue as PickerStateNotice | undefined;
        setIsPicking(Boolean(nextPicker?.active));
      }

      if (changes[key]) {
        const nextVal = changes[key].newValue;
        if (!nextVal) {
          setSession(null);
          setIsPicking(false);
        } else {
          const parsed = parseCaptureSession(nextVal);
          if (parsed.ok) {
            setSession(parsed.data);
            setIsArming(false);
          }
        }
      }
    };

    const onTabActivated = (info: chrome.tabs.TabActiveInfo): void => {
      setIsPicking(false);
      activeTabIdRef.current = info.tabId;
      setActiveTabId(info.tabId);
      void loadForTab(info.tabId);
    };

    chrome.storage.onChanged.addListener(onStorageChanged);
    chrome.tabs.onActivated.addListener(onTabActivated);

    return () => {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      chrome.tabs.onActivated.removeListener(onTabActivated);
    };
  }, [loadForTab, processPendingCapture, refreshActiveTab]);

  useEffect(() => {
    return () => {
      if (pendingUndoTimerRef.current !== null) {
        clearTimeout(pendingUndoTimerRef.current);
      }
    };
  }, []);

  const startPicker = useCallback(async (): Promise<void> => {
    if (activeTabId === undefined) return;
    setIsPicking(true);
    const res = await sendPanelMessage({ type: "START_ELEMENT_PICKER", tabId: activeTabId });
    if (!res.ok) {
      setIsPicking(false);
    }
  }, [activeTabId]);

  const cancelPicker = useCallback(async (): Promise<void> => {
    setIsPicking(false);
    if (activeTabId === undefined) return;
    await sendPanelMessage({ type: "CANCEL_ELEMENT_PICKER", tabId: activeTabId });
  }, [activeTabId]);

  const captureScreenshot = useCallback(async (): Promise<{ ok: boolean; errorCode?: string }> => {
    if (activeTabId === undefined) {
      return { ok: false, errorCode: "NO_ACTIVE_TAB" };
    }
    setIsCapturing(true);
    try {
      const rawRes = await sendPanelMessage({ type: "CAPTURE_SCREENSHOT", tabId: activeTabId });
      if (!rawRes.ok || !rawRes.capture) {
        return { ok: false, errorCode: rawRes.ok ? "CAPTURE_FAILED" : rawRes.code };
      }

      const annotated = await annotateScreenshot(rawRes.capture);
      if (!annotated.ok) {
        return { ok: false, errorCode: annotated.error.code };
      }

      await persistScreenshotBase(activeTabId, rawRes.capture, annotated.value.capturedAt);

      await sendPanelMessage({
        type: "SAVE_SCREENSHOT",
        tabId: activeTabId,
        screenshot: annotated.value,
      });

      setSession((prev) => (prev ? { ...prev, screenshot: annotated.value } : prev));
      return { ok: true };
    } finally {
      setIsCapturing(false);
    }
  }, [activeTabId, persistScreenshotBase]);

  const saveFlattenedScreenshot = useCallback(
    async (screenshot: AnnotatedScreenshot): Promise<void> => {
      if (activeTabId === undefined) return;
      await sendPanelMessage({
        type: "SAVE_SCREENSHOT",
        tabId: activeTabId,
        screenshot,
      });
      setSession((prev) => (prev ? { ...prev, screenshot } : prev));
    },
    [activeTabId],
  );

  const clearTabError = useCallback(async (): Promise<void> => {
    if (activeTabId === undefined) return;
    setTabErrorCode(null);
    await storage.setTabError(activeTabId, null);
  }, [activeTabId, storage]);

  const stopSession = useCallback(async (): Promise<void> => {
    if (activeTabId === undefined) return;
    setIsPicking(false);
    await sendPanelMessage({ type: "STOP_SESSION", tabId: activeTabId });
  }, [activeTabId]);

  const clearImmediately = useCallback(async (): Promise<void> => {
    if (activeTabId === undefined) return;
    if (pendingUndoTimerRef.current !== null) {
      clearTimeout(pendingUndoTimerRef.current);
      pendingUndoTimerRef.current = null;
    }
    undoSnapshotRef.current = null;
    await sendPanelMessage({ type: "CLEAR_SESSION", tabId: activeTabId });
    setSession(null);
  }, [activeTabId]);

  const scheduleClearWithUndo = useCallback(
    (onClearTriggered: () => void): void => {
      if (activeTabId === undefined || !session) return;
      if (pendingUndoTimerRef.current !== null) {
        clearTimeout(pendingUndoTimerRef.current);
      }
      undoSnapshotRef.current = session;
      setSession(null);
      onClearTriggered();

      const targetTabId = activeTabId;
      pendingUndoTimerRef.current = setTimeout(() => {
        pendingUndoTimerRef.current = null;
        undoSnapshotRef.current = null;
        void sendPanelMessage({ type: "CLEAR_SESSION", tabId: targetTabId });
      }, 6000);
    },
    [activeTabId, session],
  );

  const undoClear = useCallback((): void => {
    if (pendingUndoTimerRef.current !== null) {
      clearTimeout(pendingUndoTimerRef.current);
      pendingUndoTimerRef.current = null;
    }
    if (undoSnapshotRef.current) {
      setSession(undoSnapshotRef.current);
      undoSnapshotRef.current = null;
    }
  }, []);

  return {
    activeTabId,
    session,
    restrictedReason,
    tabErrorCode,
    isArming,
    isPicking,
    isCapturing,
    startPicker,
    cancelPicker,
    captureScreenshot,
    saveFlattenedScreenshot,
    clearTabError,
    stopSession,
    scheduleClearWithUndo,
    undoClear,
    clearImmediately,
  };
}
