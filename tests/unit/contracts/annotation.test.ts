import { describe, expect, test } from "bun:test";
import {
  AnnotationDocSchema,
  AnnotationRecordSchema,
  MAX_ANNOTATION_OPS,
  MAX_PEN_POINTS_PER_OP,
  MAX_PEN_POINTS_TOTAL,
  ScreenshotBaseSchema,
} from "@/contracts";

describe("annotation contracts", () => {
  const validBase = { width: 1280, height: 800, dpr: 2 };

  test("accepts valid pen, rect, redact, and badge ops", () => {
    const doc = {
      version: 1 as const,
      base: validBase,
      ops: [
        {
          type: "rect" as const,
          id: "op-1",
          color: "accent" as const,
          width: 3,
          rect: { x: 10, y: 20, width: 120, height: 48 },
          origin: "picker" as const,
          label: '[data-testid="pay"]',
        },
        {
          type: "pen" as const,
          id: "op-2",
          color: "danger" as const,
          width: 4,
          points: [
            { x: 10, y: 10 },
            { x: 30, y: 40 },
          ],
        },
        {
          type: "redact" as const,
          id: "op-3",
          rect: { x: 50, y: 50, width: 80, height: 30 },
        },
        {
          type: "badge" as const,
          id: "op-4",
          number: 1,
          at: { x: 100, y: 120 },
          linkedStepSeq: 2,
        },
      ],
    };

    const parsed = AnnotationDocSchema.safeParse(doc);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const redactOp = parsed.data.ops[2];
      expect(redactOp?.type === "redact" ? redactOp.blockSize : null).toBe(12);
    }
  });

  test("rejects duplicate op ids, duplicate badge numbers, tiny regions, and point overflows", () => {
    expect(
      AnnotationDocSchema.safeParse({
        version: 1,
        base: validBase,
        ops: [
          { type: "redact", id: "dup", rect: { x: 0, y: 0, width: 20, height: 20 } },
          { type: "redact", id: "dup", rect: { x: 30, y: 30, width: 20, height: 20 } },
        ],
      }).success,
    ).toBe(false);

    expect(
      AnnotationDocSchema.safeParse({
        version: 1,
        base: validBase,
        ops: [
          { type: "badge", id: "b1", number: 1, at: { x: 10, y: 10 } },
          { type: "badge", id: "b2", number: 1, at: { x: 20, y: 20 } },
        ],
      }).success,
    ).toBe(false);

    expect(
      AnnotationDocSchema.safeParse({
        version: 1,
        base: validBase,
        ops: [
          {
            type: "rect",
            id: "r1",
            color: "ink",
            width: 2,
            rect: { x: 0, y: 0, width: 3, height: 10 },
            origin: "user",
          },
        ],
      }).success,
    ).toBe(false);

    const tooManyOps = Array.from({ length: MAX_ANNOTATION_OPS + 1 }, (_, i) => ({
      type: "redact" as const,
      id: `r-${i}`,
      rect: { x: 0, y: 0, width: 10, height: 10 },
    }));
    expect(
      AnnotationDocSchema.safeParse({ version: 1, base: validBase, ops: tooManyOps }).success,
    ).toBe(false);

    const fullPenOps = Array.from({ length: 7 }, (_, i) => ({
      type: "pen" as const,
      id: `p-${i}`,
      color: "accent" as const,
      width: 2,
      points: Array.from({ length: MAX_PEN_POINTS_PER_OP }, (__, p) => ({ x: p, y: p })),
    }));
    expect(MAX_PEN_POINTS_PER_OP * 7).toBeGreaterThan(MAX_PEN_POINTS_TOTAL);
    expect(
      AnnotationDocSchema.safeParse({ version: 1, base: validBase, ops: fullPenOps }).success,
    ).toBe(false);
  });

  test("validates AnnotationRecord and ScreenshotBase bounds", () => {
    expect(
      AnnotationRecordSchema.safeParse({
        sessionId: "sess-1",
        doc: { version: 1, base: validBase, ops: [] },
        flattenedHash: null,
        updatedAt: 1000,
      }).success,
    ).toBe(true);

    expect(
      ScreenshotBaseSchema.safeParse({
        sessionId: "sess-1",
        dataUrl: "data:image/png;base64,QUJD",
        mimeType: "image/png",
        width: 1920,
        height: 1080,
        cssWidth: 1280,
        cssHeight: 720,
        dpr: 1.5,
        capturedAt: 1000,
      }).success,
    ).toBe(true);

    expect(
      ScreenshotBaseSchema.safeParse({
        sessionId: "sess-1",
        dataUrl: "data:image/png;base64,QUJD",
        mimeType: "image/png",
        width: 1921,
        height: 1080,
        cssWidth: 1921,
        cssHeight: 1080,
        dpr: 1,
        capturedAt: 1000,
      }).success,
    ).toBe(false);
  });
});
