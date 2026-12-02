import type { AnnotatedScreenshot, RawCaptureResult, Result, ScreenshotBase } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import {
  drawPickerHighlight,
  M1_HIGHLIGHT_COLOR,
  type HighlightCanvasSurface,
} from "@/domain/highlight-draw";

const MAX_CANVAS_WIDTH = 1920;
const PNG_BYTE_THRESHOLD = 1_572_864; // 1.5 MB

export interface Canvas2dLike {
  drawImage: (image: ImageBitmap, dx: number, dy: number, dw: number, dh: number) => void;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textBaseline: CanvasTextBaseline;
  fillRect: (x: number, y: number, w: number, h: number) => void;
  strokeRect: (x: number, y: number, w: number, h: number) => void;
  measureText: (text: string) => { readonly width: number };
  fillText: (text: string, x: number, y: number) => void;
}

export interface OffscreenCanvasLike {
  getContext: (type: "2d") => Canvas2dLike | null;
  convertToBlob: (opts: { type: "image/png" | "image/webp"; quality?: number }) => Promise<Blob>;
}

export interface AnnotatorDeps {
  readonly decodeBitmap: (blob: Blob) => Promise<ImageBitmap>;
  readonly createCanvas: (width: number, height: number) => OffscreenCanvasLike;
  readonly encodeDataUrl: (blob: Blob) => Promise<string>;
  readonly nowFn?: (() => number) | undefined;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Malformed data URL");
  }
  const meta = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;]+);base64$/i.exec(meta);
  const mimeType = mimeMatch?.[1] ?? "image/png";

  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  const mime = blob.type || "image/png";
  return `data:${mime};base64,${btoa(binary)}`;
}

function toHighlightSurface(
  ctx: Canvas2dLike,
  width: number,
  height: number,
): HighlightCanvasSurface {
  return {
    width,
    height,
    get fillStyle() {
      return ctx.fillStyle;
    },
    set fillStyle(val: string) {
      ctx.fillStyle = val;
    },
    get strokeStyle() {
      return ctx.strokeStyle;
    },
    set strokeStyle(val: string) {
      ctx.strokeStyle = val;
    },
    get lineWidth() {
      return ctx.lineWidth;
    },
    set lineWidth(val: number) {
      ctx.lineWidth = val;
    },
    get font() {
      return ctx.font;
    },
    set font(val: string) {
      ctx.font = val;
    },
    get textBaseline() {
      const tb = ctx.textBaseline;
      return tb === "top" || tb === "middle" || tb === "alphabetic" || tb === "bottom"
        ? tb
        : "alphabetic";
    },
    set textBaseline(val: "top" | "middle" | "alphabetic" | "bottom") {
      ctx.textBaseline = val;
    },
    fillRect: (x, y, w, h) => ctx.fillRect(x, y, w, h),
    strokeRect: (x, y, w, h) => ctx.strokeRect(x, y, w, h),
    measureText: (txt) => ctx.measureText(txt),
    fillText: (txt, x, y) => ctx.fillText(txt, x, y),
  };
}

function wrapOffscreen2dContext(ctx: OffscreenCanvasRenderingContext2D): Canvas2dLike {
  return {
    drawImage: (image, dx, dy, dw, dh) => ctx.drawImage(image, dx, dy, dw, dh),
    get fillStyle() {
      return typeof ctx.fillStyle === "string" ? ctx.fillStyle : "#000000";
    },
    set fillStyle(val: string) {
      ctx.fillStyle = val;
    },
    get strokeStyle() {
      return typeof ctx.strokeStyle === "string" ? ctx.strokeStyle : "#000000";
    },
    set strokeStyle(val: string) {
      ctx.strokeStyle = val;
    },
    get lineWidth() {
      return ctx.lineWidth;
    },
    set lineWidth(val: number) {
      ctx.lineWidth = val;
    },
    get font() {
      return ctx.font;
    },
    set font(val: string) {
      ctx.font = val;
    },
    get textBaseline() {
      return ctx.textBaseline;
    },
    set textBaseline(val: CanvasTextBaseline) {
      ctx.textBaseline = val;
    },
    fillRect: (x, y, w, h) => ctx.fillRect(x, y, w, h),
    strokeRect: (x, y, w, h) => ctx.strokeRect(x, y, w, h),
    measureText: (txt) => ctx.measureText(txt),
    fillText: (txt, x, y) => ctx.fillText(txt, x, y),
  };
}

function defaultDeps(): AnnotatorDeps {
  return {
    decodeBitmap: (blob) => createImageBitmap(blob),
    createCanvas: (width, height) => {
      const canvas = new OffscreenCanvas(width, height);
      return {
        getContext: (type) => {
          const ctx = canvas.getContext(type);
          return ctx ? wrapOffscreen2dContext(ctx) : null;
        },
        convertToBlob: (opts) => canvas.convertToBlob(opts),
      };
    },
    encodeDataUrl: blobToDataUrl,
    nowFn: Date.now,
  };
}

export async function annotateScreenshot(
  input: RawCaptureResult,
  deps: AnnotatorDeps = defaultDeps(),
): Promise<Result<AnnotatedScreenshot, BugContextError>> {
  let bitmap: ImageBitmap | null = null;

  try {
    const rawBlob = dataUrlToBlob(input.dataUrl);
    bitmap = await deps.decodeBitmap(rawBlob);

    const scale = bitmap.width > MAX_CANVAS_WIDTH ? MAX_CANVAS_WIDTH / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = deps.createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return err(
        new BugContextError({
          code: "CAPTURE_FAILED",
          context: "adapter",
          message: "Failed to acquire 2D OffscreenCanvas context.",
        }),
      );
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    const sel = input.selectedElement;
    if (sel?.rect) {
      drawPickerHighlight(toHighlightSurface(ctx, width, height), {
        rect: sel.rect,
        pxPerCss: input.dpr * scale,
        label: sel.primary,
        color: M1_HIGHLIGHT_COLOR,
        lineWidthPx: 3,
        withScrim: true,
      });
    }

    let mimeType: "image/png" | "image/webp" = "image/png";
    let encodedBlob = await canvas.convertToBlob({ type: "image/png" });
    if (encodedBlob.size > PNG_BYTE_THRESHOLD) {
      mimeType = "image/webp";
      encodedBlob = await canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
    }

    const pngDataUrl = await deps.encodeDataUrl(encodedBlob);
    const capturedAt = (deps.nowFn ?? Date.now)();

    return ok({
      pngDataUrl,
      mimeType,
      width,
      height,
      dpr: input.dpr,
      capturedAt,
      ...(sel?.rect
        ? {
            highlight: {
              rect: sel.rect,
              label: sel.primary,
            },
          }
        : {}),
    });
  } catch (error) {
    return err(
      new BugContextError({
        code: "CAPTURE_FAILED",
        context: "adapter",
        message: `Screenshot annotation failed: ${unknownToErrorMessage(error)}`,
      }),
    );
  } finally {
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
    }
  }
}

/**
 * Produces an unannotated, <= 1920 px wide `ScreenshotBase` suitable for RAM-only `shotbase:<tabId>`.
 */
export async function prepareScreenshotBase(
  input: RawCaptureResult,
  sessionId: string,
  capturedAt = Date.now(),
  deps: AnnotatorDeps = defaultDeps(),
): Promise<Result<ScreenshotBase, BugContextError>> {
  let bitmap: ImageBitmap | null = null;
  try {
    const rawBlob = dataUrlToBlob(input.dataUrl);
    bitmap = await deps.decodeBitmap(rawBlob);

    const scale = bitmap.width > MAX_CANVAS_WIDTH ? MAX_CANVAS_WIDTH / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = deps.createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return err(
        new BugContextError({
          code: "ANNOTATION_UNAVAILABLE",
          context: "adapter",
          message: "Failed to acquire 2D OffscreenCanvas context for base.",
        }),
      );
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    let mimeType: "image/png" | "image/webp" = "image/png";
    let encodedBlob = await canvas.convertToBlob({ type: "image/png" });
    if (encodedBlob.size > PNG_BYTE_THRESHOLD) {
      mimeType = "image/webp";
      encodedBlob = await canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
    }

    const dataUrl = await deps.encodeDataUrl(encodedBlob);
    return ok({
      sessionId,
      dataUrl,
      mimeType,
      width,
      height,
      cssWidth: Math.max(1, Math.round(input.viewport.width)),
      cssHeight: Math.max(1, Math.round(input.viewport.height)),
      dpr: input.dpr,
      capturedAt,
    });
  } catch (error) {
    return err(
      new BugContextError({
        code: "ANNOTATION_UNAVAILABLE",
        context: "adapter",
        message: `Screenshot base preparation failed: ${unknownToErrorMessage(error)}`,
      }),
    );
  } finally {
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
    }
  }
}
