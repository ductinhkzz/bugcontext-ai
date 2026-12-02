import { describe, expect, test } from "bun:test";
import { renderOps } from "@/domain/annotation-render";
import { StubRgbaSurface } from "./support/stub-surface";

describe("annotationRender", () => {
  test("burns in pixelate/solid redactions on real RGBA buffer with zero recoverable pixels", () => {
    const surface = new StubRgbaSurface(200, 100, [255, 255, 255, 255]);
    // Paint high-contrast secret stripe inside [20..80, 20..60]
    for (let y = 20; y < 60; y++) {
      for (let x = 20; x < 80; x++) {
        surface.setPixel(x, y, x % 2 === 0 ? [220, 20, 20, 255] : [10, 10, 10, 255]);
      }
    }
    // Paint tiny secret region [100..116, 10..26] (<24px -> solid opaque fill)
    for (let y = 10; y < 26; y++) {
      for (let x = 100; x < 116; x++) {
        surface.setPixel(x, y, [0, 200, 50, 255]);
      }
    }

    renderOps(surface, {
      version: 1,
      base: { width: 100, height: 50, dpr: 2 },
      ops: [
        {
          type: "redact",
          id: "r-big",
          rect: { x: 10, y: 10, width: 30, height: 20 },
          blockSize: 12,
        },
        {
          type: "redact",
          id: "r-small",
          rect: { x: 50, y: 5, width: 8, height: 8 },
          blockSize: 12,
        },
        {
          type: "pen",
          id: "p1",
          color: "danger",
          width: 2,
          points: [
            { x: 5, y: 5 },
            { x: 25, y: 25 },
          ],
        },
        {
          type: "badge",
          id: "b1",
          number: 1,
          at: { x: 75, y: 25 },
          linkedStepSeq: 1,
        },
      ],
    });

    // Inside large redacted region: alternating [220,20,20] vs [10,10,10] pixels are homogenized
    const pA = surface.getPixel(20, 20);
    const pB = surface.getPixel(21, 20);
    expect(pA).toEqual(pB);
    expect(pA[3]).toBe(255);
    expect(pA[0]).not.toBe(220);

    // Inside small redacted region (<24px): solid opaque dark fill [11, 16, 32, 255]
    expect(surface.getPixel(104, 14)).toEqual([11, 16, 32, 255]);
    expect(surface.calls.some((c) => c.op === "arc")).toBe(true);
    expect(surface.calls.some((c) => c.op === "lineTo")).toBe(true);
  });
});
