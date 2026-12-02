import type { AnnotatedScreenshot, RawCaptureResult, Result } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";

const MAX_CANVAS_WIDTH = 1920;
const PNG_BYTE_THRESHOLD = 1_572_864; // 1.5 MB
const HIGHLIGHT_COLOR = "#1D4ED8";
const LABEL_TEXT_COLOR = "#FFFFFF";
const SCRIM_COLOR = "rgba(11, 16, 32, 0.30)";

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

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function defaultDeps(): AnnotatorDeps {
  return {
    decodeBitmap: (blob) => createImageBitmap(blob),
    createCanvas: (width, height) =>
      new OffscreenCanvas(width, height) as unknown as OffscreenCanvasLike,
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
      const rx = clamp(sel.rect.x * input.dpr * scale, 0, width);
      const ry = clamp(sel.rect.y * input.dpr * scale, 0, height);
      const rw = clamp(sel.rect.width * input.dpr * scale, 0, width - rx);
      const rh = clamp(sel.rect.height * input.dpr * scale, 0, height - ry);

      if (rw > 0 && rh > 0) {
        // 4-quadrant outer dim scrim
        ctx.fillStyle = SCRIM_COLOR;
        if (ry > 0) {
          ctx.fillRect(0, 0, width, ry);
        }
        if (ry + rh < height) {
          ctx.fillRect(0, ry + rh, width, height - (ry + rh));
        }
        if (rx > 0) {
          ctx.fillRect(0, ry, rx, rh);
        }
        if (rx + rw < width) {
          ctx.fillRect(rx + rw, ry, width - (rx + rw), rh);
        }

        // 3 px accent stroke
        ctx.strokeStyle = HIGHLIGHT_COLOR;
        ctx.lineWidth = 3;
        ctx.strokeRect(rx, ry, rw, rh);

        // Selector label chip
        const label = sel.primary.slice(0, 80);
        ctx.font = '600 12px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
        ctx.textBaseline = "middle";
        const padX = 8;
        const pillH = 22;
        const measured = ctx.measureText(label).width;
        const pillW = Math.min(width - 8, Math.ceil(measured) + padX * 2);
        const pillX = clamp(rx, 4, Math.max(4, width - pillW - 4));
        const pillY = ry >= 28 ? ry - 26 : clamp(ry + 4, 4, Math.max(4, height - pillH - 4));

        ctx.fillStyle = HIGHLIGHT_COLOR;
        ctx.fillRect(pillX, pillY, pillW, pillH);

        ctx.fillStyle = LABEL_TEXT_COLOR;
        ctx.fillText(label, pillX + padX, pillY + pillH / 2);
      }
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
