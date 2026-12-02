import { useCallback, useEffect, useMemo, useState } from "react";
import { createAnnotationStorageAdapter } from "@/adapters/annotation-storage";
import {
  annotationStorageKey,
  frameworkStorageKey,
  shotbaseStorageKey,
} from "@/adapters/session-extras-keys";
import type { AnnotationRecord, FrameworkContext, Result, ScreenshotBase } from "@/contracts";
import type { BugContextError } from "@/contracts/runtime-errors";
import {
  parseAnnotationRecord,
  parseFrameworkContext,
  parseScreenshotBase,
} from "@/contracts/runtime-validators-extras";

export interface UseSessionExtrasResult {
  readonly frameworkContext: FrameworkContext | null;
  readonly screenshotBase: ScreenshotBase | null;
  readonly annotationRecord: AnnotationRecord | null;
  readonly saveAnnotationRecord: (
    record: AnnotationRecord,
  ) => Promise<Result<void, BugContextError>>;
  readonly lockAfterRedactExport: (flattenedHash: string) => Promise<void>;
  readonly refreshExtras: () => Promise<void>;
}

export function useSessionExtras(
  activeTabId: number | undefined,
  sessionId: string | undefined,
): UseSessionExtrasResult {
  const storage = useMemo(() => createAnnotationStorageAdapter(), []);
  const [frameworkContext, setFrameworkContext] = useState<FrameworkContext | null>(null);
  const [screenshotBase, setScreenshotBase] = useState<ScreenshotBase | null>(null);
  const [annotationRecord, setAnnotationRecord] = useState<AnnotationRecord | null>(null);

  const refreshExtras = useCallback(async (): Promise<void> => {
    if (activeTabId === undefined || !sessionId) {
      setFrameworkContext(null);
      setScreenshotBase(null);
      setAnnotationRecord(null);
      return;
    }

    const [fw, baseRes, annRes] = await Promise.all([
      storage.getFrameworkContext(activeTabId, sessionId),
      storage.getScreenshotBase(activeTabId, sessionId),
      storage.getAnnotationRecord(activeTabId, sessionId),
    ]);

    setFrameworkContext(fw);
    setScreenshotBase(baseRes.ok ? baseRes.value : null);
    setAnnotationRecord(annRes.ok ? annRes.value : null);
  }, [activeTabId, sessionId, storage]);

  useEffect(() => {
    void refreshExtras();
  }, [refreshExtras]);

  useEffect(() => {
    if (
      activeTabId === undefined ||
      !sessionId ||
      typeof chrome === "undefined" ||
      !chrome.storage?.onChanged
    ) {
      return;
    }

    const fwKey = frameworkStorageKey(activeTabId);
    const baseKey = shotbaseStorageKey(activeTabId);
    const annKey = annotationStorageKey(activeTabId);

    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ): void => {
      if (areaName !== "session") return;

      if (changes[fwKey]) {
        const nextFw = changes[fwKey].newValue;
        setFrameworkContext(nextFw === undefined ? null : parseFrameworkContext(nextFw, sessionId));
      }

      if (changes[baseKey]) {
        const nextBase = changes[baseKey].newValue;
        if (nextBase === undefined) {
          setScreenshotBase(null);
        } else {
          const parsed = parseScreenshotBase(nextBase);
          setScreenshotBase(parsed.ok && parsed.data.sessionId === sessionId ? parsed.data : null);
        }
      }

      if (changes[annKey]) {
        const nextAnn = changes[annKey].newValue;
        if (nextAnn === undefined) {
          setAnnotationRecord(null);
        } else {
          const parsed = parseAnnotationRecord(nextAnn);
          setAnnotationRecord(
            parsed.ok && parsed.data.sessionId === sessionId ? parsed.data : null,
          );
        }
      }
    };

    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, [activeTabId, sessionId]);

  const saveAnnotationRecord = useCallback(
    async (record: AnnotationRecord): Promise<Result<void, BugContextError>> => {
      if (activeTabId === undefined) {
        return { ok: true, value: undefined };
      }
      const res = await storage.saveAnnotationRecord(activeTabId, record);
      if (res.ok) {
        setAnnotationRecord(record);
      }
      return res;
    },
    [activeTabId, storage],
  );

  const lockAfterRedactExport = useCallback(
    async (flattenedHash: string): Promise<void> => {
      if (activeTabId === undefined || !sessionId) return;
      const res = await storage.lockAnnotationAfterRedactExport(
        activeTabId,
        sessionId,
        flattenedHash,
      );
      setScreenshotBase(null);
      if (res.ok && res.value) {
        setAnnotationRecord(res.value);
      }
    },
    [activeTabId, sessionId, storage],
  );

  return {
    frameworkContext,
    screenshotBase,
    annotationRecord,
    saveAnnotationRecord,
    lockAfterRedactExport,
    refreshExtras,
  };
}
