import { useCallback, type MutableRefObject } from "react";
import type { SafeFlattenResult } from "@/adapters/annotation-flatten";
import {
  copyImageToClipboard,
  copyPromptToClipboard,
  copyTextToClipboard,
  exportBugZip,
} from "@/adapters/clipboard-exporter";
import { dataUrlToBlob } from "@/adapters/screenshot-annotator";
import type {
  AnnotatedScreenshot,
  AnnotationDoc,
  AnnotationRecord,
  CaptureSession,
  ExtensionSettings,
  FrameworkContext,
  PromptDocument,
  Result,
  ScreenshotBase,
} from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import type { BugContextError } from "@/contracts/runtime-errors";
import { buildBugBundle, formatZipFilename } from "@/domain/bundle-builder";
import { compilePrompt } from "@/domain/prompt-compiler";
import type { TransientNotice } from "../state/panel-state";

export interface PreparedExportScreenshot {
  readonly screenshotBlob: Blob | undefined;
  readonly screenshotMimeType: "image/png" | "image/webp" | undefined;
  readonly omitScreenshot: boolean;
  readonly lockHash: string | undefined;
}

export function omittedExportScreenshot(omitScreenshot = true): PreparedExportScreenshot {
  return {
    screenshotBlob: undefined,
    screenshotMimeType: undefined,
    omitScreenshot,
    lockHash: undefined,
  };
}

export function screenshotFromBlob(
  blob: Blob,
  mimeType: "image/png" | "image/webp",
  lockHash?: string,
): PreparedExportScreenshot {
  return {
    screenshotBlob: blob,
    screenshotMimeType: mimeType,
    omitScreenshot: false,
    lockHash,
  };
}

export function screenshotFromSession(
  screenshot: AnnotatedScreenshot,
  lockHash?: string,
): PreparedExportScreenshot {
  try {
    return screenshotFromBlob(dataUrlToBlob(screenshot.pngDataUrl), screenshot.mimeType, lockHash);
  } catch (error) {
    console.warn("[BugContext] Screenshot decode failed:", unknownToErrorMessage(error));
    return omittedExportScreenshot(Boolean(lockHash));
  }
}

export interface PrepareExportScreenshotParams {
  readonly session: CaptureSession | null;
  readonly includeScreenshot: boolean;
  readonly forceScreenshot?: boolean;
  readonly screenshotBase: ScreenshotBase | null;
  readonly annotationRecord: AnnotationRecord | null;
  readonly latestDoc: AnnotationDoc | null;
  readonly saveFlattenedScreenshot: (screenshot: AnnotatedScreenshot) => Promise<void>;
  readonly persistAnnotationDoc: (
    doc: AnnotationDoc,
    flattenedHash: string | null,
  ) => Promise<void>;
  readonly showToast: (
    message: string,
    durationMs?: number,
    action?: { label: string; onAction: () => void },
  ) => void;
  readonly loadAnnotationDocFns?: () => Promise<{
    computeDocHash: (doc: AnnotationDoc) => string;
    hasRedactOps: (doc: AnnotationDoc) => boolean;
  }>;
  readonly loadFlattenWithSafety?: () => Promise<
    (base: ScreenshotBase | null, doc: AnnotationDoc) => Promise<SafeFlattenResult>
  >;
}

const REDACT_OMIT_MESSAGE =
  "Redacted screenshot could not be flattened; omitted from export for safety.";

export async function prepareExportScreenshot(
  params: PrepareExportScreenshotParams,
): Promise<PreparedExportScreenshot> {
  const { session, includeScreenshot, forceScreenshot = false } = params;
  if (!session || !session.screenshot || (!includeScreenshot && !forceScreenshot)) {
    return omittedExportScreenshot(false);
  }

  const activeDoc = params.latestDoc ?? params.annotationRecord?.doc;
  if (!activeDoc || params.annotationRecord?.locked) {
    return screenshotFromSession(session.screenshot);
  }

  const docFns = params.loadAnnotationDocFns
    ? await params.loadAnnotationDocFns()
    : await import("@/domain/annotation-doc");
  const docHash = docFns.computeDocHash(activeDoc);
  const redactPresent = docFns.hasRedactOps(activeDoc);

  if (params.annotationRecord?.flattenedHash === docHash) {
    const cached = screenshotFromSession(session.screenshot, redactPresent ? docHash : undefined);
    if (cached.screenshotBlob) {
      return cached;
    }
    if (cached.omitScreenshot) {
      params.showToast(REDACT_OMIT_MESSAGE, 4000);
      return cached;
    }
  }

  const flattenSafety = params.loadFlattenWithSafety
    ? await params.loadFlattenWithSafety()
    : (await import("@/adapters/annotation-flatten")).flattenWithSafety;
  const res = await flattenSafety(params.screenshotBase, activeDoc);

  if (!res.ok) {
    if (res.omitScreenshot) {
      params.showToast(REDACT_OMIT_MESSAGE, 4000);
      return omittedExportScreenshot(true);
    }
    return screenshotFromSession(session.screenshot);
  }

  await params.saveFlattenedScreenshot(res.value.screenshot);
  await params.persistAnnotationDoc(activeDoc, res.value.docHash);
  return screenshotFromBlob(
    res.value.blob,
    res.value.screenshot.mimeType,
    res.value.hasRedactions ? res.value.docHash : undefined,
  );
}

export interface ExecuteCopyImageParams extends PrepareExportScreenshotParams {
  readonly copyImageFn?: (blob: Blob) => Promise<Result<void, BugContextError>>;
  readonly lockAfterRedactExport: (docHash: string) => Promise<void>;
  readonly setTransientNotice: (notice: TransientNotice | null) => void;
}

export async function executeCopyImageAction(
  params: ExecuteCopyImageParams,
): Promise<{ readonly ok: boolean; readonly omitted: boolean }> {
  const artifact = await prepareExportScreenshot({ ...params, forceScreenshot: true });
  if (artifact.omitScreenshot) {
    return { ok: false, omitted: true };
  }
  if (!artifact.screenshotBlob) {
    params.setTransientNotice({ code: "S8_COPY_REJECTED", message: "Couldn't copy" });
    return { ok: false, omitted: false };
  }
  const copyFn = params.copyImageFn ?? copyImageToClipboard;
  const res = await copyFn(artifact.screenshotBlob);
  if (!res.ok) {
    params.setTransientNotice({ code: "S8_COPY_REJECTED", message: "Couldn't copy" });
    return { ok: false, omitted: false };
  }
  if (artifact.lockHash) {
    await params.lockAfterRedactExport(artifact.lockHash);
  }
  params.showToast("Screenshot copied to clipboard.", 3000);
  return { ok: true, omitted: false };
}

export interface UseExportActionsParams {
  readonly session: CaptureSession | null;
  readonly promptDoc: PromptDocument | null;
  readonly hasData: boolean;
  readonly settings: ExtensionSettings;
  readonly includeScreenshot: boolean;
  readonly activeFramework: FrameworkContext | undefined;
  readonly activeAnnotations: AnnotationDoc | undefined;
  readonly screenshotBase: ScreenshotBase | null;
  readonly annotationRecord: AnnotationRecord | null;
  readonly latestDocRef: MutableRefObject<AnnotationDoc | null>;
  readonly copyTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  readonly isAnnotating: boolean;
  readonly multiMimeFallback: boolean;
  readonly redactionTotal: number;
  readonly setIsAnnotating: (value: boolean) => void;
  readonly setTransientNotice: (notice: TransientNotice | null) => void;
  readonly setMultiMimeFallback: (value: boolean) => void;
  readonly setCopyDone: (value: boolean) => void;
  readonly setLiveAnnouncement: (msg: string) => void;
  readonly setToastNull: () => void;
  readonly showToast: (
    message: string,
    durationMs?: number,
    action?: { label: string; onAction: () => void },
  ) => void;
  readonly saveFlattenedScreenshot: (screenshot: AnnotatedScreenshot) => Promise<void>;
  readonly persistAnnotationDoc: (
    doc: AnnotationDoc,
    flattenedHash: string | null,
  ) => Promise<void>;
  readonly lockAfterRedactExport: (docHash: string) => Promise<void>;
  readonly clearImmediately: () => Promise<void>;
}

export function useExportActions(params: UseExportActionsParams) {
  const {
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
    setToastNull,
    showToast,
    saveFlattenedScreenshot,
    persistAnnotationDoc,
    lockAfterRedactExport,
    clearImmediately,
  } = params;

  const compileEffectivePrompt = useCallback(
    (omitScreenshot: boolean, fallbackDoc: PromptDocument): PromptDocument => {
      if (!session || !omitScreenshot) {
        return fallbackDoc;
      }
      return compilePrompt(session, {
        budgetTokens: settings.tokenBudget,
        stepLimit: settings.stepLimit,
        maskEmails: settings.maskEmails,
        includeScreenshotNote: false,
        framework: activeFramework,
        annotations: latestDocRef.current ?? activeAnnotations,
      });
    },
    [
      activeAnnotations,
      activeFramework,
      latestDocRef,
      session,
      settings.maskEmails,
      settings.stepLimit,
      settings.tokenBudget,
    ],
  );

  const runPrepareScreenshot = useCallback(
    (forceScreenshot = false) =>
      prepareExportScreenshot({
        session,
        includeScreenshot,
        forceScreenshot,
        screenshotBase,
        annotationRecord,
        latestDoc: latestDocRef.current,
        saveFlattenedScreenshot,
        persistAnnotationDoc,
        showToast,
      }),
    [
      annotationRecord,
      includeScreenshot,
      latestDocRef,
      persistAnnotationDoc,
      saveFlattenedScreenshot,
      screenshotBase,
      session,
      showToast,
    ],
  );

  const handleCopyPrompt = useCallback(async (): Promise<void> => {
    if (!session || !promptDoc || !hasData) {
      setLiveAnnouncement("Nothing captured yet");
      return;
    }

    if (isAnnotating) {
      setIsAnnotating(false);
    }

    const artifact = await runPrepareScreenshot(false);
    const effectivePrompt = compileEffectivePrompt(artifact.omitScreenshot, promptDoc);
    const pngBlob =
      artifact.screenshotBlob && artifact.screenshotMimeType === "image/png"
        ? artifact.screenshotBlob
        : undefined;

    const res = await copyPromptToClipboard({
      markdown: effectivePrompt.markdown,
      screenshotPngBlob: pngBlob,
      multiMimeEnabled: !multiMimeFallback,
    });

    if (!res.ok) {
      setTransientNotice({ code: "S8_COPY_REJECTED", message: "Couldn't copy" });
      return;
    }

    if (artifact.lockHash) {
      await lockAfterRedactExport(artifact.lockHash);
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

    const toastMsg = `Prompt copied · ≈${effectivePrompt.estimatedTokens.toLocaleString()} tokens · ${redactionTotal} secrets redacted. Paste into Cursor, Claude Code or your issue.`;
    showToast(toastMsg, 4500);
    setLiveAnnouncement(toastMsg);
  }, [
    compileEffectivePrompt,
    copyTimerRef,
    hasData,
    isAnnotating,
    lockAfterRedactExport,
    multiMimeFallback,
    promptDoc,
    redactionTotal,
    runPrepareScreenshot,
    session,
    setCopyDone,
    setIsAnnotating,
    setLiveAnnouncement,
    setMultiMimeFallback,
    setTransientNotice,
    showToast,
  ]);

  const handleCopyImage = useCallback(async (): Promise<void> => {
    if (!session?.screenshot) return;
    if (isAnnotating) {
      setIsAnnotating(false);
    }
    await executeCopyImageAction({
      session,
      includeScreenshot,
      forceScreenshot: true,
      screenshotBase,
      annotationRecord,
      latestDoc: latestDocRef.current,
      saveFlattenedScreenshot,
      persistAnnotationDoc,
      showToast,
      lockAfterRedactExport,
      setTransientNotice,
    });
  }, [
    annotationRecord,
    includeScreenshot,
    isAnnotating,
    latestDocRef,
    lockAfterRedactExport,
    persistAnnotationDoc,
    saveFlattenedScreenshot,
    screenshotBase,
    session,
    setIsAnnotating,
    setTransientNotice,
    showToast,
  ]);

  const handleExportZip = useCallback(async (): Promise<void> => {
    if (!session || !promptDoc || !hasData) {
      setLiveAnnouncement("Nothing captured yet");
      return;
    }

    if (isAnnotating) {
      setIsAnnotating(false);
    }

    const artifact = await runPrepareScreenshot(false);
    const effectiveAnnotations = latestDocRef.current ?? activeAnnotations;
    const effectivePrompt = compileEffectivePrompt(artifact.omitScreenshot, promptDoc);

    const baseBundle = buildBugBundle(session, {
      framework: activeFramework,
      annotations: effectiveAnnotations,
      omitScreenshot: artifact.omitScreenshot,
    });

    let playwrightSpec: string | undefined;
    if (settings.enablePlaywrightExport && session.steps.length > 0) {
      const { toPlaywrightSpec } = await import("@/domain/playwright-spec");
      const specRes = toPlaywrightSpec(baseBundle);
      if (specRes.ok) {
        playwrightSpec = specRes.value;
      }
    }

    const bundle =
      playwrightSpec !== undefined
        ? buildBugBundle(session, {
            framework: activeFramework,
            annotations: effectiveAnnotations,
            omitScreenshot: artifact.omitScreenshot,
            playwrightSpec,
          })
        : baseBundle;

    const filename = formatZipFilename(Date.now());
    const res = await exportBugZip({
      promptMarkdown: effectivePrompt.markdown,
      bundleJson: JSON.stringify(bundle, null, 2),
      screenshotBlob: artifact.screenshotBlob,
      screenshotMimeType: artifact.screenshotMimeType,
      playwrightSpec,
      enablePlaywrightExport: settings.enablePlaywrightExport,
      filename,
    });

    if (!res.ok) {
      setTransientNotice({
        code: "S10_EXPORT_FAILED",
        message: "Export failed — try Copy instead",
      });
      return;
    }

    if (artifact.lockHash) {
      await lockAfterRedactExport(artifact.lockHash);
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
          setToastNull();
        },
      });
    }
  }, [
    activeAnnotations,
    activeFramework,
    clearImmediately,
    compileEffectivePrompt,
    hasData,
    isAnnotating,
    latestDocRef,
    lockAfterRedactExport,
    promptDoc,
    runPrepareScreenshot,
    session,
    settings.clearAfterExport,
    settings.enablePlaywrightExport,
    setIsAnnotating,
    setLiveAnnouncement,
    setToastNull,
    setTransientNotice,
    showToast,
  ]);

  const handleCopyPlaywright = useCallback(async (): Promise<void> => {
    if (!session || !settings.enablePlaywrightExport || session.steps.length === 0) {
      return;
    }
    const { toPlaywrightSpec } = await import("@/domain/playwright-spec");
    const bundle = buildBugBundle(session, {
      framework: activeFramework,
      annotations: latestDocRef.current ?? activeAnnotations,
    });
    const specRes = toPlaywrightSpec(bundle);
    if (!specRes.ok) {
      setTransientNotice({ code: "S8_COPY_REJECTED", message: "Couldn't copy" });
      showToast(specRes.error.message, 3500);
      return;
    }

    const copyRes = await copyTextToClipboard(specRes.value);
    if (!copyRes.ok) {
      setTransientNotice({ code: "S8_COPY_REJECTED", message: "Couldn't copy" });
      return;
    }

    setTransientNotice(null);
    const msg = "Playwright test copied (repro.spec.ts) · No credentials included.";
    showToast(msg, 4000);
    setLiveAnnouncement(msg);
  }, [
    activeAnnotations,
    activeFramework,
    latestDocRef,
    session,
    settings.enablePlaywrightExport,
    setLiveAnnouncement,
    setTransientNotice,
    showToast,
  ]);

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
    [setTransientNotice, showToast],
  );

  return {
    handleCopyPrompt,
    handleCopyImage,
    handleExportZip,
    handleCopyPlaywright,
    handleCopyPlainText,
  };
}
