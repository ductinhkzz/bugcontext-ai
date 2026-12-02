import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  copyImageToClipboard,
  copyPromptToClipboard,
  exportBugZip,
  MULTI_MIME_CLIPBOARD,
} from "@/adapters/clipboard-exporter";
import { dataUrlToBlob } from "@/adapters/screenshot-annotator";
import { buildBugBundle, formatZipFilename } from "@/domain/bundle-builder";
import { compilePrompt } from "@/domain/prompt-compiler";
import { countRedactionTotal } from "@/domain/redaction-counts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { useCaptureSession } from "../hooks/use-capture-session";
import { usePanelShortcuts } from "../hooks/use-panel-shortcuts";
import { useSettings } from "../hooks/use-settings";
import {
  deriveStatusStrip,
  hasCapturedData,
  type PanelTabId,
  type StatusStripPresentation,
  type TransientNotice,
} from "../state/panel-state";
import { ActionFooter } from "./action-footer";
import { CaptureList, type SelectedDetailItem } from "./capture-list";
import { CounterTiles } from "./counter-tiles";
import { DetailSheet } from "./detail-sheet";
import { PanelHeader } from "./panel-header";
import { PreviewPane } from "./preview-pane";
import { SettingsSheet } from "./settings-sheet";
import { ShortcutsSheet } from "./shortcuts-sheet";
import { StatusStrip } from "./status-strip";
import { TabBar } from "./tab-bar";
import { Toast, type ToastNotice } from "./toast";
import { TrustBar } from "./trust-bar";

export function AppShell() {
  const { settings, updateSettings } = useSettings();
  const {
    session,
    restrictedReason,
    tabErrorCode,
    isArming,
    isPicking,
    isCapturing,
    startPicker,
    cancelPicker,
    captureScreenshot,
    clearTabError,
    stopSession,
    scheduleClearWithUndo,
    undoClear,
    clearImmediately,
  } = useCaptureSession();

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

  const settingsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const shortcutsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const prevScreenshotAtRef = useRef<number | undefined>(undefined);
  const lastCounterAnnounceAtRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setIncludeScreenshot(settings.includeScreenshotDefault);
  }, [settings.includeScreenshotDefault]);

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
    return () => {
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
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

  const promptDoc = useMemo(() => {
    if (!session) return null;
    return compilePrompt(session, {
      budgetTokens: settings.tokenBudget,
      stepLimit: settings.stepLimit,
      maskEmails: settings.maskEmails,
      includeScreenshotNote: includeScreenshot,
    });
  }, [session, settings.tokenBudget, settings.stepLimit, settings.maskEmails, includeScreenshot]);

  const redactionTotal = useMemo(() => {
    if (!session) return 0;
    return countRedactionTotal(session.health.redactionsByClass);
  }, [session]);

  const status = useMemo(
    () =>
      deriveStatusStrip({
        session,
        restrictedReason,
        isArming,
        isPicking,
        isCapturing,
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
      quotaDismissed,
      transientNotice,
      promptDoc,
    ],
  );

  const hasData = hasCapturedData(session);
  const canInteractWithPage = Boolean(session && session.state === "ARMED" && !restrictedReason);

  const handleCopyPrompt = useCallback(async (): Promise<void> => {
    if (!session || !promptDoc || !hasData) {
      setLiveAnnouncement("Nothing captured yet");
      return;
    }

    let pngBlob: Blob | undefined;
    if (includeScreenshot && session.screenshot && session.screenshot.mimeType === "image/png") {
      try {
        pngBlob = dataUrlToBlob(session.screenshot.pngDataUrl);
      } catch (error) {
        console.warn(
          "[BugContext] Screenshot decode failed on Copy:",
          unknownToErrorMessage(error),
        );
        showToast("Screenshot could not be decoded; copying prompt text only.", 3500);
        pngBlob = undefined;
      }
    }

    const res = await copyPromptToClipboard({
      markdown: promptDoc.markdown,
      screenshotPngBlob: pngBlob,
      multiMimeEnabled: !multiMimeFallback,
    });

    if (!res.ok) {
      setTransientNotice({
        code: "S8_COPY_REJECTED",
        message: "Couldn't copy",
      });
      return;
    }

    if (pngBlob && res.value.mode === "text-only") {
      setMultiMimeFallback(true);
    }

    setTransientNotice(null);
    setCopyDone(true);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopyDone(false);
    }, 2500);

    const toastMsg = `Prompt copied · ≈${promptDoc.estimatedTokens.toLocaleString()} tokens · ${redactionTotal} secrets redacted. Paste into Cursor, Claude Code or your issue.`;
    showToast(toastMsg, 4500);
    setLiveAnnouncement(toastMsg);
  }, [
    session,
    promptDoc,
    hasData,
    includeScreenshot,
    multiMimeFallback,
    redactionTotal,
    showToast,
  ]);

  const currentScreenshot = session?.screenshot;
  const handleCopyImage = useCallback(async (): Promise<void> => {
    if (!currentScreenshot) return;
    try {
      const blob = dataUrlToBlob(currentScreenshot.pngDataUrl);
      const res = await copyImageToClipboard(blob);
      if (res.ok) {
        showToast("Screenshot copied to clipboard.", 3000);
      } else {
        setTransientNotice({ code: "S8_COPY_REJECTED", message: "Couldn't copy" });
      }
    } catch (error) {
      console.warn(
        "[BugContext] Screenshot decode failed on Copy Image:",
        unknownToErrorMessage(error),
      );
      setTransientNotice({ code: "S8_COPY_REJECTED", message: "Couldn't copy" });
    }
  }, [currentScreenshot, showToast]);

  const handleExportZip = useCallback(async (): Promise<void> => {
    if (!session || !promptDoc || !hasData) {
      setLiveAnnouncement("Nothing captured yet");
      return;
    }

    const bundle = buildBugBundle(session, "1.0.1");
    const filename = formatZipFilename(Date.now());
    let screenshotBlob: Blob | undefined;
    if (includeScreenshot && session.screenshot) {
      try {
        screenshotBlob = dataUrlToBlob(session.screenshot.pngDataUrl);
      } catch (error) {
        console.warn(
          "[BugContext] Screenshot decode failed on Export:",
          unknownToErrorMessage(error),
        );
        setTransientNotice({
          code: "S10_EXPORT_FAILED",
          message: "Export failed — try Copy instead",
        });
        return;
      }
    }

    const res = await exportBugZip({
      promptMarkdown: promptDoc.markdown,
      bundleJson: JSON.stringify(bundle, null, 2),
      screenshotBlob,
      screenshotMimeType: session.screenshot?.mimeType,
      filename,
    });

    if (!res.ok) {
      setTransientNotice({
        code: "S10_EXPORT_FAILED",
        message: "Export failed — try Copy instead",
      });
      return;
    }

    setTransientNotice(null);
    const msg = `Saved ${filename}. Contains the prompt, annotated screenshot and bug-bundle.json.`;

    if (settings.clearAfterExport) {
      await clearImmediately();
      showToast(msg, 4500);
    } else {
      showToast(msg, 5000, {
        label: "Clear session",
        onAction: () => {
          void clearImmediately();
          setToast(null);
        },
      });
    }
  }, [
    session,
    promptDoc,
    hasData,
    includeScreenshot,
    settings.clearAfterExport,
    clearImmediately,
    showToast,
  ]);

  const handleTakeScreenshot = useCallback(async (): Promise<void> => {
    if (!canInteractWithPage || isCapturing) return;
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
    [stopSession, scheduleClearWithUndo, showToast, undoClear, cancelPicker, handleCopyPrompt],
  );

  const handleCopyPlainText = useCallback(
    async (text: string): Promise<void> => {
      const res = await copyPromptToClipboard({
        markdown: text,
        multiMimeEnabled: false,
      });
      if (res.ok) {
        showToast("Copied to clipboard.", 2500);
      } else {
        setTransientNotice({ code: "S8_COPY_REJECTED", message: "Couldn't copy" });
      }
    },
    [showToast],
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
    onOpenShortcuts: () => setShortcutsOpen(true),
    onEscape: handleCloseSheetsOrOverlay,
  });

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-bg text-text">
      <div data-testid="live-region" role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      <PanelHeader
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        settingsTriggerRef={settingsTriggerRef}
        shortcutsTriggerRef={shortcutsTriggerRef}
      />

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <StatusStrip status={status} onAction={handleStatusAction} />

        <CounterTiles
          stepsCount={stepsCount}
          networkCount={networkCount}
          consoleCount={consoleCount}
        />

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
            includeScreenshot={includeScreenshot}
            onToggleIncludeScreenshot={() => setIncludeScreenshot((v) => !v)}
            onTakeScreenshot={() => {
              void handleTakeScreenshot();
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
            showCoachCard={!settings.onboardingDismissed}
            onDismissCoach={() => {
              void updateSettings({ onboardingDismissed: true });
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
        <TrustBar redactionTotal={redactionTotal} />
        <ActionFooter
          canInteractWithPage={canInteractWithPage}
          hasData={hasData}
          isPicking={isPicking}
          isCapturing={isCapturing}
          copyDone={copyDone}
          copyRejected={status.stateId === "S8"}
          estimatedTokens={promptDoc?.estimatedTokens ?? 0}
          tokenBudget={settings.tokenBudget}
          overBudget={promptDoc?.overBudget ?? false}
          includeScreenshot={includeScreenshot}
          hasScreenshot={Boolean(session?.screenshot)}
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
        />
      </footer>

      <Toast toast={toast} onDismiss={() => setToast(null)} />

      <DetailSheet
        selected={selectedDetail}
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
