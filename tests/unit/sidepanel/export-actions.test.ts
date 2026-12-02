import { describe, expect, test } from "bun:test";
import type { AnnotationDoc, CaptureSession, ScreenshotBase } from "@/contracts";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import { createEmptySession } from "@/domain/session-reducer";
import {
  executeCopyImageAction,
  prepareExportScreenshot,
} from "@/sidepanel/hooks/use-export-actions";

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const REDACTED_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEwAhDAAMeAQQ2+W3KAAAAAElFTkSuQmCC";

function makeSessionWithShot(): CaptureSession {
  const base = createEmptySession({
    sessionId: "sess-1",
    tabId: 1,
    origin: "https://app.test",
    startedAt: 1000,
    env: {
      url: "https://app.test",
      title: "App",
      userAgent: "Chrome",
      viewport: { width: 800, height: 600 },
      dpr: 1,
      locale: "en-US",
      timezone: "UTC",
      colorScheme: "no-preference",
      capturedAt: new Date(1000).toISOString(),
      iframesCaptured: false,
    },
  });
  return {
    ...base,
    screenshot: {
      pngDataUrl: TINY_PNG_DATA_URL,
      mimeType: "image/png",
      width: 800,
      height: 600,
      dpr: 1,
      capturedAt: 1000,
    },
  };
}

function makeRedactDoc(): AnnotationDoc {
  return {
    version: 1,
    base: { width: 800, height: 600, dpr: 1 },
    ops: [
      {
        id: "redact-1",
        type: "redact",
        rect: { x: 10, y: 10, width: 80, height: 40 },
        blockSize: 12,
      },
    ],
  };
}

const SAMPLE_BASE: ScreenshotBase = {
  sessionId: "sess-1",
  dataUrl: TINY_PNG_DATA_URL,
  mimeType: "image/png",
  width: 800,
  height: 600,
  cssWidth: 800,
  cssHeight: 600,
  dpr: 1,
  capturedAt: 1000,
};

describe("INV-M2-2 export screenshot safety gate (Copy Image & prepareExportScreenshot)", () => {
  test("Copy Image flattens uncommitted redact op even when includeScreenshot is false", async () => {
    const session = makeSessionWithShot();
    const redactDoc = makeRedactDoc();
    const copiedBlobs: Blob[] = [];
    const lockedHashes: string[] = [];
    const savedShots: string[] = [];
    const toasts: string[] = [];

    const res = await executeCopyImageAction({
      session,
      includeScreenshot: false,
      screenshotBase: SAMPLE_BASE,
      annotationRecord: null,
      latestDoc: redactDoc,
      saveFlattenedScreenshot: async (s) => {
        savedShots.push(s.pngDataUrl);
      },
      persistAnnotationDoc: async () => undefined,
      showToast: (msg) => {
        toasts.push(msg);
      },
      lockAfterRedactExport: async (hash) => {
        lockedHashes.push(hash);
      },
      setTransientNotice: () => undefined,
      loadFlattenWithSafety: async () => async () => ({
        ok: true,
        value: {
          screenshot: {
            pngDataUrl: REDACTED_PNG_DATA_URL,
            mimeType: "image/png",
            width: 800,
            height: 600,
            dpr: 1,
            capturedAt: 2000,
          },
          blob: new Blob(["flattened-redacted"], { type: "image/png" }),
          docHash: "hash-redact-1",
          hasRedactions: true,
        },
      }),
      copyImageFn: async (blob) => {
        copiedBlobs.push(blob);
        return ok(undefined);
      },
    });

    expect(res).toEqual({ ok: true, omitted: false });
    expect(savedShots).toEqual([REDACTED_PNG_DATA_URL]);
    expect(lockedHashes).toEqual(["hash-redact-1"]);
    expect(copiedBlobs.length).toBe(1);
    expect(await copiedBlobs[0]?.text()).toBe("flattened-redacted");
    expect(toasts.some((m) => m.includes("Screenshot copied"))).toBe(true);
  });

  test("Copy Image omits screenshot and refuses clipboard write if flatten fails with redact op", async () => {
    const session = makeSessionWithShot();
    const redactDoc = makeRedactDoc();
    const copiedBlobs: Blob[] = [];
    const toasts: string[] = [];

    const res = await executeCopyImageAction({
      session,
      includeScreenshot: false,
      screenshotBase: SAMPLE_BASE,
      annotationRecord: null,
      latestDoc: redactDoc,
      saveFlattenedScreenshot: async () => undefined,
      persistAnnotationDoc: async () => undefined,
      showToast: (msg) => {
        toasts.push(msg);
      },
      lockAfterRedactExport: async () => undefined,
      setTransientNotice: () => undefined,
      loadFlattenWithSafety: async () => async () => ({
        ok: false,
        error: new BugContextError({
          code: "ANNOTATION_FLATTEN_FAILED",
          context: "adapter",
          message: "Forced flatten failure",
        }),
        omitScreenshot: true,
      }),
      copyImageFn: async (blob) => {
        copiedBlobs.push(blob);
        return ok(undefined);
      },
    });

    expect(res).toEqual({ ok: false, omitted: true });
    expect(copiedBlobs).toEqual([]);
    expect(toasts.some((m) => m.includes("omitted from export for safety"))).toBe(true);
  });

  test("prepareExportScreenshot returns empty non-omitted when includeScreenshot is false and forceScreenshot is unset", async () => {
    const out = await prepareExportScreenshot({
      session: makeSessionWithShot(),
      includeScreenshot: false,
      screenshotBase: SAMPLE_BASE,
      annotationRecord: null,
      latestDoc: makeRedactDoc(),
      saveFlattenedScreenshot: async () => undefined,
      persistAnnotationDoc: async () => undefined,
      showToast: () => undefined,
    });

    expect(out).toEqual({
      screenshotBlob: undefined,
      screenshotMimeType: undefined,
      omitScreenshot: false,
      lockHash: undefined,
    });
  });

  test("executeCopyImageAction sets S8 notice when clipboard write rejects", async () => {
    const notices: string[] = [];
    const res = await executeCopyImageAction({
      session: makeSessionWithShot(),
      includeScreenshot: true,
      screenshotBase: SAMPLE_BASE,
      annotationRecord: null,
      latestDoc: null,
      saveFlattenedScreenshot: async () => undefined,
      persistAnnotationDoc: async () => undefined,
      showToast: () => undefined,
      lockAfterRedactExport: async () => undefined,
      setTransientNotice: (n) => {
        if (n) notices.push(n.code);
      },
      copyImageFn: async () =>
        err(
          new BugContextError({
            code: "CLIPBOARD_REJECTED",
            context: "adapter",
            message: "Focus lost",
          }),
        ),
    });

    expect(res).toEqual({ ok: false, omitted: false });
    expect(notices).toEqual(["S8_COPY_REJECTED"]);
  });
});
