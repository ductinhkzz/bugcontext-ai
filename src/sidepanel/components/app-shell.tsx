import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MULTI_MIME_CLIPBOARD } from "@/adapters/clipboard-exporter";
import type { AnnotationDoc, AnnotationRecord } from "@/contracts";
import { compilePrompt } from "@/domain/prompt-compiler";
import { countRedactionTotal } from "@/domain/redaction-counts";
import { useCaptureSession } from "../hooks/use-capture-session";
import { useExportActions } from "../hooks/use-export-actions";
import { usePanelShortcuts } from "../hooks/use-panel-shortcuts";
import { useSessionExtras } from "../hooks/use-session-extras";
import { useSettings } from "../hooks/use-settings";
import {
  deriveHeaderPill,
  deriveStatusStrip,
  hasCapturedData,
  isContextualAlertState,
  type PanelTabId,
  type StatusStripPresentation,
  type TransientNotice,
} from "../state/panel-state";
import { ActionFooter } from "./action-footer";
import { CaptureList, type SelectedDetailItem } from "./capture-list";
import { DetailSheet } from "./detail-sheet";
import { PanelHeader } from "./panel-header";
import { PreviewPane } from "./preview-pane";
import { SettingsSheet } from "./settings-sheet";
import { ShortcutsSheet } from "./shortcuts-sheet";
import { StatusStrip } from "./status-strip";
import { TabBar } from "./tab-bar";
import { Toast, type ToastNotice } from "./toast";

export function AppShell() {
  const { settings, updateSettings } = useSettings();
  const {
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
  } = useCaptureSession();

  const {
    frameworkContext,
    screenshotBase,
    annotationRecord,
    saveAnnotationRecord,
    lockAfterRedactExport,
  } = useSessionExtras(activeTabId, session?.sessionId);

  const [activeTab, setActiveTab] = useState<PanelTabId>("steps");
  const [includeScreenshot, setIncludeScreenshot] = useState(settings.includeScreenshotDefault);
  const [selectedDetail, setSelectedDetail] = useState<SelectedDetailItem | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [copyDone, setCopyDone] = useState(false);
  const [quotaDismissed, setQuotaDismissed] = useState(false);
  const [transientNotice, setTransientNotice] = useState<TransientNotice | null>(null);
  const [multiMimeFallback, setMultiMimeFallback] = useState(!MULTI_MIME_CLIPBOARD);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [isAnnotating, setIsAnnotating] = useState(false);
  const [annotatorDegraded, setAnnotatorDegraded] = useState(false);

  const settingsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const shortcutsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const prevScreenshotAtRef = useRef<number | undefined>(undefined);
  const lastCounterAnnounceAtRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDocRef = useRef<AnnotationDoc | null>(null);

  useEffect(() => {
    setIncludeScreenshot(settings.includeScreenshotDefault);
  }, [settings.includeScreenshotDefault]);

  useEffect(() => {
    latestDocRef.current = annotationRecord?.doc ?? null;
  }, [annotationRecord]);

  useEffect(() => {
    setIsAnnotating(false);
    setAnnotatorDegraded(false);
    latestDocRef.current = null;
  }, [activeTabId, session?.sessionId]);

  useEffect(() => {
    if (tabErrorCode === "CAPTURE_GRANT_LOST") {
      setTransientNotice({
        code: "S13_CAPTURE_GRANT_LOST",
        message: "Press Alt+Shift+S or click the toolbar icon to capture",
      });
    }
  }, [tabErrorCode]);

  useEffect(() => {
    const shot = session?.screenshot;
    if (shot && shot.capturedAt !== prevScreenshotAtRef.current) {
      prevScreenshotAtRef.current = shot.capturedAt;
      setActiveTab("preview");
      setLiveAnnouncement(
        shot.highlight
          ? `Screenshot captured, highlight on ${shot.highlight.label}`
          : "Screenshot captured",
      );
    }
  }, [session?.screenshot]);

  const stepsCount = session?.steps.length ?? 0;
  const networkCount = session?.networkFailures.length ?? 0;
  const consoleCount = session?.consoleIssues.length ?? 0;

  useEffect(() => {
    if (!session) return;
    const now = Date.now();
    if (now - lastCounterAnnounceAtRef.current >= 5000) {
      lastCounterAnnounceAtRef.current = now;
      setLiveAnnouncement(
        `${stepsCount} steps, ${networkCount} network failures, ${consoleCount} console issues`,
      );
    }
  }, [session, stepsCount, networkCount, consoleCount]);

  useEffect(() => {
    const toastRef = toastTimerRef;
    const copyRef = copyTimerRef;
    return () => {
      if (toastRef.current !== null) clearTimeout(toastRef.current);
      if (copyRef.current !== null) clearTimeout(copyRef.current);
    };
  }, []);

  const showToast = useCallback(
    (
      message: string,
      durationMs = 4000,
      action?: { label: string; onAction: () => void },
    ): void => {
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
      setToast({
        id: Date.now(),
        message,
        ...(action ? { actionLabel: action.label, onAction: action.onAction } : {}),
      });
      toastTimerRef.current = setTimeout(() => {
        toastTimerRef.current = null;
        setToast(null);
      }, durationMs);
    },
    [],
  );

  const activeFramework = settings.includeFrameworkContext
    ? (frameworkContext ?? undefined)
    : undefined;
  const activeAnnotations = annotationRecord?.doc;

  const promptDoc = useMemo(() => {
    if (!session) return null;
    return compilePrompt(session, {
      budgetTokens: settings.tokenBudget,
      stepLimit: settings.stepLimit,
      maskEmails: settings.maskEmails,
      includeScreenshotNote: includeScreenshot,
      framework: activeFramework,
      annotations: activeAnnotations,
    });
  }, [
    session,
    settings.tokenBudget,
    settings.stepLimit,
    settings.maskEmails,
    includeScreenshot,
    activeFramework,
    activeAnnotations,
  ]);

  const redactionTotal = useMemo(() => {
    if (!session) return 0;
    return countRedactionTotal(session.health.redactionsByClass);
  }, [session]);

  const panelInput = useMemo(
    () => ({
      session,
      restrictedReason,
      isArming,
      isPicking,
      isCapturing,
      isAnnotating,
      annotatorDegraded,
      quotaNoticeDismissed: quotaDismissed,
      transientNotice,
      promptDoc,
    }),
    [
      session,
      restrictedReason,
      isArming,
      isPicking,
      isCapturing,
      isAnnotating,
      annotatorDegraded,
      quotaDismissed,
      transientNotice,
      promptDoc,
    ],
  );

  const status = useMemo(() => deriveStatusStrip(panelInput), [panelInput]);
  const pill = useMemo(() => deriveHeaderPill(panelInput), [panelInput]);
  const isContextualAlert = isContextualAlertState(status.stateId);

  const hasData = hasCapturedData(session);
  const canInteractWithPage = Boolean(session && session.state === "ARMED" && !restrictedReason);

  const persistAnnotationDoc = useCallback(
    async (doc: AnnotationDoc, flattenedHash: string | null): Promise<void> => {
      if (!session) return;
      const record: AnnotationRecord = {
        sessionId: session.sessionId,
        doc,
        flattenedHash,
        locked: annotationRecord?.locked ?? false,
        updatedAt: Date.now(),
      };
      await saveAnnotationRecord(record);
    },
    [annotationRecord?.locked, saveAnnotationRecord, session],
  );

  const handleAnnotatorDocChange = useCallback(
    (doc: AnnotationDoc): void => {
      latestDocRef.current = doc;
      void persistAnnotationDoc(doc, null);
    },
    [persistAnnotationDoc],
  );

  const finishAnnotating = useCallback(
    async (explicitDoc?: AnnotationDoc): Promise<void> => {
      setIsAnnotating(false);
      const targetDoc = explicitDoc ?? latestDocRef.current ?? annotationRecord?.doc;
      if (!targetDoc || !session) return;
      latestDocRef.current = targetDoc;

      const { flattenWithSafety } = await import("@/adapters/annotation-flatten");
      const res = await flattenWithSafety(screenshotBase, targetDoc);
      if (res.ok) {
        await saveFlattenedScreenshot(res.value.screenshot);
        await persistAnnotationDoc(targetDoc, res.value.docHash);
      } else {
        await persistAnnotationDoc(targetDoc, null);
      }
    },
    [annotationRecord?.doc, persistAnnotationDoc, saveFlattenedScreenshot, screenshotBase, session],
  );

  const {
    handleCopyPrompt,
    handleCopyImage,
    handleExportZip,
    handleCopyPlaywright,
    handleCopyPlainText,
  } = useExportActions({
    session,
    promptDoc,
    hasData,
    settings,
    includeScreenshot,
    activeFramework,
    activeAnnotations,
    screenshotBase,
    annotationRecord,
    latestDocRef,
    copyTimerRef,
    isAnnotating,
    multiMimeFallback,
    redactionTotal,
    setIsAnnotating,
    setTransientNotice,
    setMultiMimeFallback,
    setCopyDone,
    setLiveAnnouncement,
    setToastNull: () => setToast(null),
    showToast,
    saveFlattenedScreenshot,
    persistAnnotationDoc,
    lockAfterRedactExport,
    clearImmediately,
  });

  const handleTakeScreenshot = useCallback(async (): Promise<void> => {
    if (!canInteractWithPage || isCapturing) return;
    setIsAnnotating(false);
    setAnnotatorDegraded(false);
    const res = await captureScreenshot();
    if (!res.ok && res.errorCode === "CAPTURE_GRANT_LOST") {
      setTransientNotice({
        code: "S13_CAPTURE_GRANT_LOST",
        message: "Press Alt+Shift+S or click the toolbar icon to capture",
      });
    } else if (res.ok) {
      setTransientNotice(null);
      void clearTabError();
    }
  }, [canInteractWithPage, isCapturing, captureScreenshot, clearTabError]);

  const handleToggleAnnotate = useCallback((): void => {
    if (isAnnotating) {
      void finishAnnotating();
      return;
    }
    if (!session?.screenshot || !screenshotBase || annotationRecord?.locked || isCapturing) {
      return;
    }
    setActiveTab("preview");
    setAnnotatorDegraded(false);
    setIsAnnotating(true);
  }, [
    annotationRecord?.locked,
    finishAnnotating,
    isAnnotating,
    isCapturing,
    screenshotBase,
    session?.screenshot,
  ]);

  const handleTogglePick = useCallback((): void => {
    if (!canInteractWithPage) return;
    if (isPicking) {
      void cancelPicker();
    } else {
      void startPicker();
    }
  }, [canInteractWithPage, isPicking, cancelPicker, startPicker]);

  const handleStatusAction = useCallback(
    (kind: NonNullable<StatusStripPresentation["actionKind"]>): void => {
      switch (kind) {
        case "stop": {
          void stopSession();
          break;
        }
        case "clear": {
          scheduleClearWithUndo(() => {
            showToast("Session cleared", 6000, {
              label: "Undo",
              onAction: () => {
                undoClear();
                setToast(null);
              },
            });
          });
          break;
        }
        case "cancel-pick": {
          void cancelPicker();
          break;
        }
        case "done-annotate": {
          void finishAnnotating();
          break;
        }
        case "retry-copy": {
          void handleCopyPrompt();
          break;
        }
        case "dismiss-quota": {
          setQuotaDismissed(true);
          break;
        }
      }
    },
    [
      stopSession,
      scheduleClearWithUndo,
      showToast,
      undoClear,
      cancelPicker,
      finishAnnotating,
      handleCopyPrompt,
    ],
  );

  const closeDetailSheet = useCallback((): void => {
    setSelectedDetail(null);
    const trigger = detailTriggerRef.current;
    detailTriggerRef.current = null;
    if (trigger && trigger.isConnected) {
      requestAnimationFrame(() => {
        trigger.focus();
      });
    }
  }, []);

  const handleCloseSheetsOrOverlay = useCallback((): void => {
    if (selectedDetail) {
      closeDetailSheet();
      return;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      settingsTriggerRef.current?.focus();
      return;
    }
    if (shortcutsOpen) {
      setShortcutsOpen(false);
      shortcutsTriggerRef.current?.focus();
      return;
    }
    if (isAnnotating) {
      void finishAnnotating();
      return;
    }
    if (isPicking) {
      void cancelPicker();
      return;
    }
    if (toast) {
      setToast(null);
    }
  }, [
    selectedDetail,
    closeDetailSheet,
    settingsOpen,
    shortcutsOpen,
    isAnnotating,
    finishAnnotating,
    isPicking,
    cancelPicker,
    toast,
  ]);

  usePanelShortcuts({
    enabled: true,
    onCopyPrompt: () => {
      void handleCopyPrompt();
    },
    onExportZip: () => {
      void handleExportZip();
    },
    onTogglePick: handleTogglePick,
    onToggleAnnotate: handleToggleAnnotate,
    onOpenShortcuts: () => setShortcutsOpen(true),
    onEscape: handleCloseSheetsOrOverlay,
  });

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-bg text-text">
      <div data-testid="live-region" role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      <PanelHeader
        status={status}
        pill={pill}
        isContextualAlert={isContextualAlert}
        onHeaderAction={handleStatusAction}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        settingsTriggerRef={settingsTriggerRef}
        shortcutsTriggerRef={shortcutsTriggerRef}
      />

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <StatusStrip status={status} onAction={handleStatusAction} />

        <TabBar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          stepsCount={stepsCount}
          networkCount={networkCount}
          consoleCount={consoleCount}
          hasScreenshot={Boolean(session?.screenshot)}
        />

        {activeTab === "preview" ? (
          <PreviewPane
            session={session}
            promptDoc={promptDoc}
            frameworkContext={frameworkContext}
            includeFrameworkContext={settings.includeFrameworkContext}
            enablePlaywrightExport={settings.enablePlaywrightExport}
            screenshotBase={screenshotBase}
            annotationRecord={annotationRecord}
            isAnnotating={isAnnotating}
            annotatorDegraded={annotatorDegraded}
            includeScreenshot={includeScreenshot}
            onToggleIncludeScreenshot={() => setIncludeScreenshot((v) => !v)}
            onTakeScreenshot={() => {
              void handleTakeScreenshot();
            }}
            onToggleAnnotate={handleToggleAnnotate}
            onExitAnnotator={() => {
              setAnnotatorDegraded(false);
              setIsAnnotating(false);
            }}
            onAnnotatorDocChange={handleAnnotatorDocChange}
            onAnnotatorDone={(doc) => {
              void finishAnnotating(doc);
            }}
            onAnnotatorDegraded={() => {
              setIsAnnotating(false);
              setAnnotatorDegraded(true);
            }}
            onCopyPlaywright={() => {
              void handleCopyPlaywright();
            }}
            onCopyImage={() => {
              void handleCopyImage();
            }}
            showCopyImageButton={multiMimeFallback}
            isCapturing={isCapturing}
            canCapture={canInteractWithPage}
          />
        ) : (
          <CaptureList
            activeTab={activeTab}
            session={session}
            restrictedReason={restrictedReason}
            isArming={isArming}
            isPicking={isPicking}
            isCapturing={isCapturing}
            canInteractWithPage={canInteractWithPage}
            onQuickPick={handleTogglePick}
            onQuickScreenshot={() => {
              void handleTakeScreenshot();
            }}
            onSelectItem={(item) => {
              detailTriggerRef.current =
                document.activeElement instanceof HTMLElement ? document.activeElement : null;
              setSelectedDetail(item);
            }}
          />
        )}
      </main>

      <footer className="shrink-0">
        <ActionFooter
          canInteractWithPage={canInteractWithPage}
          hasData={hasData}
          hasSteps={stepsCount > 0}
          isPicking={isPicking}
          isCapturing={isCapturing}
          copyDone={copyDone}
          copyRejected={status.stateId === "S8"}
          redactionTotal={redactionTotal}
          estimatedTokens={promptDoc?.estimatedTokens ?? 0}
          tokenBudget={settings.tokenBudget}
          overBudget={promptDoc?.overBudget ?? false}
          includeScreenshot={includeScreenshot}
          hasScreenshot={Boolean(session?.screenshot)}
          enablePlaywrightExport={settings.enablePlaywrightExport}
          onTogglePick={handleTogglePick}
          onCaptureScreenshot={() => {
            void handleTakeScreenshot();
          }}
          onCopyPrompt={() => {
            void handleCopyPrompt();
          }}
          onExportZip={() => {
            void handleExportZip();
          }}
          onToggleIncludeScreenshot={() => setIncludeScreenshot((v) => !v)}
          onTogglePlaywrightExport={() => {
            void updateSettings({ enablePlaywrightExport: !settings.enablePlaywrightExport });
          }}
          onCopyPlaywright={() => {
            void handleCopyPlaywright();
          }}
        />
      </footer>

      <Toast toast={toast} onDismiss={() => setToast(null)} />

      <DetailSheet
        selected={selectedDetail}
        frameworkContext={settings.includeFrameworkContext ? frameworkContext : null}
        onClose={closeDetailSheet}
        onCopyItem={(text) => {
          void handleCopyPlainText(text);
        }}
      />

      <SettingsSheet
        open={settingsOpen}
        settings={settings}
        health={session?.health}
        onUpdateSettings={(patch) => {
          void updateSettings(patch);
        }}
        onCopyDiagnostics={(payload) => {
          void handleCopyPlainText(payload);
        }}
        onClose={() => {
          setSettingsOpen(false);
          settingsTriggerRef.current?.focus();
        }}
      />

      <ShortcutsSheet
        open={shortcutsOpen}
        onClose={() => {
          setShortcutsOpen(false);
          shortcutsTriggerRef.current?.focus();
        }}
      />
    </div>
  );
}
