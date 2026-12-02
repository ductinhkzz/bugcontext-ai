import type {
  AnnotatedScreenshot,
  AnnotationDoc,
  DrawSurface,
  Result,
  ScreenshotBase,
} from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import { computeDocHash, hasRedactOps } from "@/domain/annotation-doc";
import { renderOps } from "@/domain/annotation-render";
import { createDomSurface, type CanvasContext2DLike } from "./dom-surface";
import { blobToDataUrl, dataUrlToBlob } from "./screenshot-annotator";

const MAX_EXPORT_WIDTH = 1920;
const MAX_EXPORT_EDGE = 8192;
const PNG_BYTE_THRESHOLD = 1_572_864; // 1.5 MB
const DEFAULT_FLATTEN_TIMEOUT_MS = 3000;

export interface OffscreenCanvasFlattenLike {
  readonly width: number;
  readonly height: number;
  getContext: (type: "2d") => OffscreenCanvasRenderingContext2D | null;
  convertToBlob: (opts: { type: "image/png" | "image/webp"; quality?: number }) => Promise<Blob>;
}

export interface HtmlCanvasFlattenLike {
  width: number;
  height: number;
  getContext: (type: "2d") => CanvasRenderingContext2D | null;
  toBlob: (cb: (blob: Blob | null) => void, type?: string, quality?: number) => void;
}

export interface FlattenDeps {
  readonly decodeBitmap?: ((blob: Blob) => Promise<ImageBitmap>) | undefined;
  readonly createOffscreenCanvas?:
    | ((w: number, h: number) => OffscreenCanvasFlattenLike | null)
    | undefined;
  readonly createHtmlCanvas?: ((w: number, h: number) => HtmlCanvasFlattenLike | null) | undefined;
  readonly wrapSurface?:
    | ((ctx: CanvasContext2DLike, w: number, h: number) => DrawSurface)
    | undefined;
  readonly encodeDataUrl?: ((blob: Blob) => Promise<string>) | undefined;
  readonly timeoutMs?: number | undefined;
  readonly nowFn?: (() => number) | undefined;
}

export interface FlattenedOutput {
  readonly screenshot: AnnotatedScreenshot;
  readonly blob: Blob;
  readonly docHash: string;
  readonly hasRedactions: boolean;
}

export type SafeFlattenResult =
  | { readonly ok: true; readonly value: FlattenedOutput }
  | { readonly ok: false; readonly error: BugContextError; readonly omitScreenshot: boolean };

function defaultOffscreenFactory(w: number, h: number): OffscreenCanvasFlattenLike | null {
  if (typeof OffscreenCanvas === "undefined") {
    return null;
  }
  const canvas = new OffscreenCanvas(w, h);
  return {
    width: canvas.width,
    height: canvas.height,
    getContext: (type) => canvas.getContext(type),
    convertToBlob: (opts) => canvas.convertToBlob(opts),
  };
}

function defaultHtmlCanvasFactory(w: number, h: number): HtmlCanvasFlattenLike | null {
  if (typeof document === "undefined") {
    return null;
  }
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return el;
}

function htmlCanvasToBlob(
  canvas: HtmlCanvasFlattenLike,
  type: "image/png" | "image/webp",
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error(`HTMLCanvasElement.toBlob returned null for ${type}`));
        }
      },
      type,
      quality,
    );
  });
}

async function flattenInner(
  base: ScreenshotBase,
  doc: AnnotationDoc,
  deps: FlattenDeps,
): Promise<Result<FlattenedOutput, BugContextError>> {
  let bitmap: ImageBitmap | null = null;

  try {
    const decode =
      deps.decodeBitmap ??
      ((b: Blob) =>
        typeof createImageBitmap === "function"
          ? createImageBitmap(b)
          : Promise.reject(new Error("createImageBitmap unavailable")));

    try {
      bitmap = await decode(dataUrlToBlob(base.dataUrl));
    } catch (decodeErr) {
      return err(
        new BugContextError({
          code: "ANNOTATION_UNAVAILABLE",
          context: "adapter",
          message: `Screenshot decode failed: ${unknownToErrorMessage(decodeErr)}`,
        }),
      );
    }

    const scale = Math.min(1, MAX_EXPORT_WIDTH / bitmap.width, MAX_EXPORT_EDGE / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const offscreen = (deps.createOffscreenCanvas ?? defaultOffscreenFactory)(width, height);
    const offscreenCtx = offscreen?.getContext("2d") ?? null;

    let ctx: CanvasContext2DLike | null = offscreenCtx;
    let encodeBlob: ((type: "image/png" | "image/webp", quality?: number) => Promise<Blob>) | null =
      offscreen && offscreenCtx
        ? (type, quality) =>
            offscreen.convertToBlob(quality !== undefined ? { type, quality } : { type })
        : null;

    if (!ctx || !encodeBlob) {
      const htmlCanvas = (deps.createHtmlCanvas ?? defaultHtmlCanvasFactory)(width, height);
      const htmlCtx = htmlCanvas?.getContext("2d") ?? null;
      if (htmlCanvas && htmlCtx) {
        ctx = htmlCtx;
        encodeBlob = (type, quality) => htmlCanvasToBlob(htmlCanvas, type, quality);
      }
    }

    if (!ctx || !encodeBlob) {
      return err(
        new BugContextError({
          code: "ANNOTATION_UNAVAILABLE",
          context: "adapter",
          message: "No 2D canvas context available in OffscreenCanvas or HTMLCanvasElement.",
        }),
      );
    }

    ctx.drawImage(bitmap, 0, 0, width, height);
    const surface = (deps.wrapSurface ?? createDomSurface)(ctx, width, height);
    renderOps(surface, doc, { previewRedact: false });

    let mimeType: "image/png" | "image/webp" = "image/png";
    let blob = await encodeBlob("image/png");
    if (blob.size > PNG_BYTE_THRESHOLD) {
      mimeType = "image/webp";
      blob = await encodeBlob("image/webp", 0.9);
    }

    const pngDataUrl = await (deps.encodeDataUrl ?? blobToDataUrl)(blob);
    const capturedAt = (deps.nowFn ?? Date.now)();
    const pickerOp = doc.ops.find((op) => op.type === "rect" && op.origin === "picker");

    const screenshot: AnnotatedScreenshot = {
      pngDataUrl,
      mimeType,
      width,
      height,
      dpr: base.dpr,
      capturedAt,
      ...(pickerOp && pickerOp.type === "rect"
        ? {
            highlight: {
              rect: pickerOp.rect,
              label: pickerOp.label ?? "selected",
            },
          }
        : {}),
    };

    return ok({
      screenshot,
      blob,
      docHash: computeDocHash(doc),
      hasRedactions: hasRedactOps(doc),
    });
  } catch (error) {
    return err(
      new BugContextError({
        code: "ANNOTATION_FLATTEN_FAILED",
        context: "adapter",
        message: `Annotation flatten failed: ${unknownToErrorMessage(error)}`,
      }),
    );
  } finally {
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
    }
  }
}

/**
 * Lazily flattens `ScreenshotBase` + `AnnotationDoc` with burn-in redactions,
 * <= 1920 px cap, PNG->WebP fallback > 1.5 MB, and a 3000 ms timeout.
 */
export async function flattenAnnotations(
  base: ScreenshotBase,
  doc: AnnotationDoc,
  deps: FlattenDeps = {},
): Promise<Result<FlattenedOutput, BugContextError>> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_FLATTEN_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeoutPromise = new Promise<Result<FlattenedOutput, BugContextError>>((resolve) => {
      timer = setTimeout(() => {
        resolve(
          err(
            new BugContextError({
              code: "ANNOTATION_FLATTEN_FAILED",
              context: "adapter",
              message: `Annotation flatten timed out after ${timeoutMs} ms.`,
            }),
          ),
        );
      }, timeoutMs);
    });

    return await Promise.race([flattenInner(base, doc, deps), timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * INV-M2-2: If flattening fails (or base is missing) and the doc contains a redact op,
 * `omitScreenshot` is true so an unredacted screenshot is never exported.
 */
export async function flattenWithSafety(
  base: ScreenshotBase | null,
  doc: AnnotationDoc,
  deps: FlattenDeps = {},
): Promise<SafeFlattenResult> {
  const redactPresent = hasRedactOps(doc);
  if (!base) {
    return {
      ok: false,
      error: new BugContextError({
        code: "ANNOTATION_UNAVAILABLE",
        context: "adapter",
        message: "Screenshot base is unavailable.",
      }),
      omitScreenshot: redactPresent,
    };
  }
  const res = await flattenAnnotations(base, doc, deps);
  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      omitScreenshot: redactPresent,
    };
  }
  return res;
}
