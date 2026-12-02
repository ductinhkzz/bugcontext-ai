import { describe, expect, test } from "bun:test";
import {
  annotateScreenshot,
  dataUrlToBlob,
  type AnnotatorDeps,
  type Canvas2dLike,
} from "@/adapters/screenshot-annotator";

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("screenshotAnnotator", () => {
  test("decodes dataUrl via atob (zero fetch) and draws scrim, stroke, and selector chip", async () => {
    const blob = dataUrlToBlob(TINY_PNG_DATA_URL);
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBeGreaterThan(10);

    const drawCalls: string[] = [];
    let closeCalled = false;

    const fakeCtx: Canvas2dLike = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textBaseline: "alphabetic",
      drawImage: (_img, _dx, _dy, dw, dh) => {
        drawCalls.push(`drawImage:${dw}x${dh}`);
      },
      fillRect: (x, y, w, h) => {
        drawCalls.push(
          `fillRect:${fakeCtx.fillStyle}:${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`,
        );
      },
      strokeRect: (x, y, w, h) => {
        drawCalls.push(
          `strokeRect:${fakeCtx.strokeStyle}:${fakeCtx.lineWidth}:${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`,
        );
      },
      measureText: (txt) => ({ width: txt.length * 7 }),
      fillText: (txt) => {
        drawCalls.push(`fillText:${txt}`);
      },
    };

    const deps: AnnotatorDeps = {
      decodeBitmap: async () =>
        ({
          width: 2400,
          height: 1200,
          close: () => {
            closeCalled = true;
          },
        }) as unknown as ImageBitmap,
      createCanvas: () => ({
        getContext: () => fakeCtx,
        convertToBlob: async (opts) =>
          new Blob([new Uint8Array(opts.type === "image/png" ? 2_000_000 : 200_000)], {
            type: opts.type,
          }),
      }),
      encodeDataUrl: async (b) => `data:${b.type};base64,QUJD`,
      nowFn: () => 123456,
    };

    const res = await annotateScreenshot(
      {
        dataUrl: TINY_PNG_DATA_URL,
        viewport: { width: 1200, height: 600 },
        dpr: 2,
        selectedElement: {
          primary: '[data-testid="pay"]',
          fallbacks: [],
          tag: "button",
          rect: { x: 100, y: 80, width: 200, height: 48 },
        },
      },
      deps,
    );

    expect(res.ok).toBe(true);
    expect(closeCalled).toBe(true);
    if (res.ok) {
      // Downscaled from 2400 -> 1920 and PNG > 1.5MB fell back to webp
      expect(res.value.width).toBe(1920);
      expect(res.value.height).toBe(960);
      expect(res.value.mimeType).toBe("image/webp");
      expect(res.value.highlight?.label).toBe('[data-testid="pay"]');
      expect(drawCalls.some((c) => c.startsWith("strokeRect:#1D4ED8:3:"))).toBe(true);
      expect(drawCalls.some((c) => c.includes('fillText:[data-testid="pay"]'))).toBe(true);
    }
  });
});
