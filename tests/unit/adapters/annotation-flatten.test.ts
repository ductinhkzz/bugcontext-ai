import { describe, expect, test } from "bun:test";
import {
  flattenAnnotations,
  flattenWithSafety,
  type FlattenDeps,
} from "@/adapters/annotation-flatten";
import type { AnnotationDoc, DrawSurface, ScreenshotBase } from "@/contracts";
import { StubRgbaSurface } from "../domain/support/stub-surface";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function makeBase(): ScreenshotBase {
  return {
    sessionId: "sess-1",
    dataUrl: TINY_PNG,
    mimeType: "image/png",
    width: 1280,
    height: 800,
    cssWidth: 1280,
    cssHeight: 800,
    dpr: 1,
    capturedAt: 1000,
  };
}

function makeDoc(withRedact = true): AnnotationDoc {
  return {
    version: 1,
    base: { width: 1280, height: 800, dpr: 1 },
    ops: [
      {
        type: "rect",
        id: "picker-1",
        color: "accent",
        width: 3,
        rect: { x: 10, y: 20, width: 100, height: 40 },
        origin: "picker",
        label: '[data-testid="pay"]',
      },
      ...(withRedact
        ? [
            {
              type: "redact" as const,
              id: "red-1",
              rect: { x: 200, y: 100, width: 60, height: 30 },
              blockSize: 12,
            },
          ]
        : []),
      {
        type: "badge",
        id: "b1",
        number: 1,
        at: { x: 50, y: 50 },
        linkedStepSeq: 1,
      },
    ],
  };
}

function makeStubOffscreen(
  surfaceRef: { current: StubRgbaSurface | null },
  opts: { pngSize?: number; webpSize?: number; nullCtx?: boolean } = {},
) {
  return (w: number, h: number) => {
    const stub = new StubRgbaSurface(w, h);
    surfaceRef.current = stub;
    return {
      width: w,
      height: h,
      getContext: () =>
        opts.nullCtx
          ? null
          : ({
              drawImage: () => undefined,
              fillStyle: "",
              strokeStyle: "",
              lineWidth: 1,
              lineCap: "butt",
              lineJoin: "miter",
              globalAlpha: 1,
              font: "",
              textBaseline: "alphabetic",
              save: () => stub.save(),
              restore: () => stub.restore(),
              beginPath: () => stub.beginPath(),
              moveTo: (x: number, y: number) => stub.moveTo(x, y),
              lineTo: (x: number, y: number) => stub.lineTo(x, y),
              arc: (x: number, y: number, r: number, s: number, e: number) =>
                stub.arc(x, y, r, s, e),
              closePath: () => stub.closePath(),
              stroke: () => stub.stroke(),
              fill: () => stub.fill(),
              fillRect: (x: number, y: number, rw: number, rh: number) =>
                stub.fillRect(x, y, rw, rh),
              strokeRect: (x: number, y: number, rw: number, rh: number) =>
                stub.strokeRect(x, y, rw, rh),
              fillText: (t: string, x: number, y: number) => stub.fillText(t, x, y),
              measureText: (t: string) => stub.measureText(t),
              getImageData: (x: number, y: number, rw: number, rh: number) =>
                stub.getImageData(x, y, rw, rh),
              putImageData: (img: unknown, x: number, y: number) =>
                stub.putImageData(img as ReturnType<DrawSurface["getImageData"]>, x, y),
            } as unknown as OffscreenCanvasRenderingContext2D),
      convertToBlob: async (cfg: { type: "image/png" | "image/webp" }) =>
        new Blob(
          [
            new Uint8Array(
              cfg.type === "image/png" ? (opts.pngSize ?? 1024) : (opts.webpSize ?? 512),
            ),
          ],
          { type: cfg.type },
        ),
    };
  };
}

describe("annotationFlatten", () => {
  test("flattens via OffscreenCanvas, downscales <= 1920, falls back PNG->WebP > 1.5 MB", async () => {
    const surfaceRef: { current: StubRgbaSurface | null } = { current: null };
    let closed = false;

    const deps: FlattenDeps = {
      decodeBitmap: async () =>
        ({
          width: 2560,
          height: 1600,
          close: () => {
            closed = true;
          },
        }) as unknown as ImageBitmap,
      createOffscreenCanvas: makeStubOffscreen(surfaceRef, {
        pngSize: 2_000_000,
        webpSize: 400_000,
      }),
      wrapSurface: (_ctx, w, h) => {
        const s = new StubRgbaSurface(w, h);
        surfaceRef.current = s;
        return s;
      },
      encodeDataUrl: async (b) => `data:${b.type};base64,QUJD`,
      nowFn: () => 9999,
    };

    const res = await flattenAnnotations(makeBase(), makeDoc(true), deps);
    expect(res.ok).toBe(true);
    expect(closed).toBe(true);
    if (res.ok) {
      expect(res.value.screenshot.width).toBe(1920);
      expect(res.value.screenshot.height).toBe(1200);
      expect(res.value.screenshot.mimeType).toBe("image/webp");
      expect(res.value.hasRedactions).toBe(true);
      expect(res.value.docHash.length).toBe(16);
      expect(surfaceRef.current?.calls.some((c) => c.op === "putImageData")).toBe(true);
    }
  });

  test("falls back to HTMLCanvasElement.toBlob when OffscreenCanvas context is null", async () => {
    const surfaceRef: { current: StubRgbaSurface | null } = { current: null };
    let htmlUsed = false;

    const deps: FlattenDeps = {
      decodeBitmap: async () =>
        ({ width: 1280, height: 800, close: () => undefined }) as unknown as ImageBitmap,
      createOffscreenCanvas: makeStubOffscreen(surfaceRef, { nullCtx: true }),
      createHtmlCanvas: (w, h) => {
        htmlUsed = true;
        const stub = new StubRgbaSurface(w, h);
        return {
          width: w,
          height: h,
          getContext: () => ({ drawImage: () => undefined }) as unknown as CanvasRenderingContext2D,
          toBlob: (cb: (b: Blob | null) => void, type?: string) => {
            cb(new Blob([new Uint8Array(256)], { type: type ?? "image/png" }));
          },
          _stub: stub,
        };
      },
      wrapSurface: (_ctx, w, h) => new StubRgbaSurface(w, h),
      encodeDataUrl: async (b) => `data:${b.type};base64,QUJD`,
    };

    const res = await flattenAnnotations(makeBase(), makeDoc(false), deps);
    expect(htmlUsed).toBe(true);
    expect(res.ok).toBe(true);
  });

  test("returns ANNOTATION_UNAVAILABLE if both canvas paths yield null 2D context", async () => {
    const surfaceRef: { current: StubRgbaSurface | null } = { current: null };
    const res = await flattenAnnotations(makeBase(), makeDoc(false), {
      decodeBitmap: async () =>
        ({ width: 1280, height: 800, close: () => undefined }) as unknown as ImageBitmap,
      createOffscreenCanvas: makeStubOffscreen(surfaceRef, { nullCtx: true }),
      createHtmlCanvas: (w, h) => ({
        width: w,
        height: h,
        getContext: () => null,
        toBlob: () => undefined,
      }),
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("ANNOTATION_UNAVAILABLE");
    }
  });

  test("enforces timeout with ANNOTATION_FLATTEN_FAILED and INV-M2-2 omits screenshot on redact failure", async () => {
    const res = await flattenWithSafety(makeBase(), makeDoc(true), {
      timeoutMs: 10,
      decodeBitmap: () => new Promise(() => undefined), // never resolves
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("ANNOTATION_FLATTEN_FAILED");
      expect(res.omitScreenshot).toBe(true);
    }

    const nonRedactRes = await flattenWithSafety(null, makeDoc(false));
    expect(nonRedactRes.ok).toBe(false);
    if (!nonRedactRes.ok) {
      expect(nonRedactRes.error.code).toBe("ANNOTATION_UNAVAILABLE");
      expect(nonRedactRes.omitScreenshot).toBe(false);
    }
  });
});
