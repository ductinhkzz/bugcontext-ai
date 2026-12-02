import { describe, expect, test } from "bun:test";
import {
  AnnotationRecordSchema,
  FrameworkContextSchema,
  MAX_ANNOTATION_OPS,
  MAX_ANNOTATION_RECORD_BYTES,
  MAX_BASE_DATA_URL_CHARS,
  ScreenshotBaseSchema,
} from "@/contracts";
import {
  parseAnnotationRecord,
  parseFrameworkContext,
  parseScreenshotBase,
} from "@/contracts/runtime-validators-extras";

describe("runtime-validators-extras Zod parity corpus", () => {
  test("FrameworkContext parity across valid, boundary, oversize, wrong-type, and __proto__ inputs", () => {
    const valid = {
      version: 1,
      sessionId: "sess-fw",
      probedAt: 0,
      status: "detected",
      framework: "react",
      frameworkVersion: "19.3.1",
      componentChain: Array.from({ length: 8 }, (_, i) => `Comp${i}`),
      stateKeys: Array.from({ length: 10 }, (_, i) => `key${i}`),
      rootSelector: "#__next",
      nextjs: { version: "15.0.0", router: "pages", route: "/a/[b]", routeIsPattern: true },
      redactions: 2,
    };
    const protoExtra = JSON.parse(
      JSON.stringify(valid).replace("{", '{"__proto__":{"polluted":true},'),
    ) as unknown;

    const validCases: unknown[] = [
      valid,
      {
        version: 1,
        sessionId: "sess-fw",
        probedAt: 100,
        status: "unknown",
        framework: "unknown",
      },
      protoExtra,
    ];

    for (const input of validCases) {
      const zRes = FrameworkContextSchema.safeParse(input);
      const hRes = parseFrameworkContext(input, "sess-fw");
      expect(zRes.success).toBe(true);
      expect(hRes).not.toBeNull();
      if (zRes.success && hRes) {
        expect(hRes).toEqual(zRes.data);
        expect(Object.prototype.hasOwnProperty.call(hRes, "__proto__")).toBe(false);
      }
    }

    const invalidCases: unknown[] = [
      null,
      [],
      { ...valid, version: 2 },
      { ...valid, probedAt: -1 },
      { ...valid, status: "bogus" },
      { ...valid, framework: "svelte" },
      { ...valid, componentChain: Array.from({ length: 9 }, (_, i) => `C${i}`) },
      { ...valid, stateKeys: Array.from({ length: 11 }, (_, i) => `k${i}`) },
      { ...valid, frameworkVersion: "x".repeat(33) },
      { ...valid, nextjs: { router: "other", routeIsPattern: false } },
      JSON.parse('{"__proto__":{"polluted":true}}'),
    ];

    for (const input of invalidCases) {
      expect(FrameworkContextSchema.safeParse(input).success).toBe(false);
      expect(parseFrameworkContext(input, "sess-fw")).toBeNull();
    }

    expect(parseFrameworkContext(valid, "other-session")).toBeNull();
  });

  test("AnnotationRecord parity across valid, boundary, oversize, wrong-type, and __proto__ inputs", () => {
    const valid = {
      sessionId: "sess-ann",
      doc: {
        version: 1,
        base: { width: 1280, height: 800, dpr: 2 },
        ops: [
          {
            type: "rect",
            id: "r1",
            color: "accent",
            width: 3,
            rect: { x: 1, y: 2, width: 4, height: 4 },
            origin: "picker",
            label: "#btn",
          },
          {
            type: "pen",
            id: "p1",
            color: "danger",
            width: 16,
            points: [
              { x: 0, y: 0 },
              { x: 10, y: 10 },
            ],
          },
          {
            type: "redact",
            id: "rd1",
            rect: { x: 5, y: 5, width: 20, height: 20 },
          },
          {
            type: "badge",
            id: "b1",
            number: 99,
            at: { x: 40, y: 50 },
            linkedStepSeq: 1,
          },
        ],
      },
      flattenedHash: "abc123",
      locked: true,
      updatedAt: 500,
    };
    const protoExtra = JSON.parse(
      JSON.stringify(valid).replace("{", '{"__proto__":{"polluted":true},'),
    ) as unknown;

    for (const input of [valid, protoExtra]) {
      const zRes = AnnotationRecordSchema.safeParse(input);
      const hRes = parseAnnotationRecord(input);
      expect(zRes.success).toBe(true);
      expect(hRes.ok).toBe(true);
      if (zRes.success && hRes.ok) {
        expect(hRes.data).toEqual(zRes.data);
      }
    }

    const invalidCases: unknown[] = [
      null,
      { ...valid, sessionId: "" },
      { ...valid, flattenedHash: "x".repeat(33) },
      { ...valid, doc: { ...valid.doc, base: { width: 0, height: 10, dpr: 1 } } },
      {
        ...valid,
        doc: {
          ...valid.doc,
          ops: Array.from({ length: MAX_ANNOTATION_OPS + 1 }, (_, i) => ({
            type: "redact",
            id: `rd-${i}`,
            rect: { x: 0, y: 0, width: 10, height: 10 },
          })),
        },
      },
      {
        ...valid,
        doc: {
          ...valid.doc,
          ops: [
            { type: "badge", id: "b1", number: 1, at: { x: 0, y: 0 } },
            { type: "badge", id: "b2", number: 1, at: { x: 1, y: 1 } },
          ],
        },
      },
      {
        ...valid,
        doc: {
          ...valid.doc,
          ops: [{ type: "redact", id: "dup", rect: { x: 0, y: 0, width: 3, height: 10 } }],
        },
      },
      {
        ...valid,
        doc: {
          ...valid.doc,
          ops: [
            {
              type: "pen",
              id: "p",
              color: "ink",
              width: 2,
              points: [
                { x: NaN, y: 0 },
                { x: 1, y: 1 },
              ],
            },
          ],
        },
      },
    ];

    for (const input of invalidCases) {
      expect(AnnotationRecordSchema.safeParse(input).success).toBe(false);
      expect(parseAnnotationRecord(input).ok).toBe(false);
    }

    // Explicit MAX_ANNOTATION_RECORD_BYTES guard on runtime parser
    const hugeOps = Array.from({ length: MAX_ANNOTATION_OPS }, (_, i) => ({
      type: "rect" as const,
      id: `op-${i}`,
      color: "accent" as const,
      width: 2,
      rect: { x: 0, y: 0, width: 10, height: 10 },
      origin: "user" as const,
      label: "x".repeat(300),
    }));
    // Force > MAX_ANNOTATION_RECORD_BYTES via 200 * 1400? 200 * 350 = 70 KB, so make a pen op with long floats or check size logic:
    const bigPoints = Array.from({ length: 1500 }, (_, i) => ({
      x: i + 0.123456789012345,
      y: i + 0.987654321098765,
    }));
    const bigOps = Array.from({ length: 6 }, (_, i) => ({
      type: "pen" as const,
      id: `big-${i}`,
      color: "accent" as const,
      width: 2,
      points: bigPoints,
    }));
    const bigRecord = {
      ...valid,
      doc: { ...valid.doc, ops: [...hugeOps.slice(0, 194), ...bigOps] },
    };
    expect(JSON.stringify(bigRecord).length).toBeGreaterThan(MAX_ANNOTATION_RECORD_BYTES);
    expect(parseAnnotationRecord(bigRecord).ok).toBe(false);
  });

  test("ScreenshotBase parity across valid, oversize, wrong-type, and __proto__ inputs", () => {
    const valid = {
      sessionId: "sess-shot",
      dataUrl: "data:image/webp;base64,QUJD",
      mimeType: "image/webp",
      width: 1920,
      height: 1080,
      cssWidth: 1280,
      cssHeight: 720,
      dpr: 1.5,
      capturedAt: 0,
    };
    const protoExtra = JSON.parse(
      JSON.stringify(valid).replace("{", '{"__proto__":{"polluted":true},'),
    ) as unknown;

    for (const input of [valid, protoExtra]) {
      const zRes = ScreenshotBaseSchema.safeParse(input);
      const hRes = parseScreenshotBase(input);
      expect(zRes.success).toBe(true);
      expect(hRes.ok).toBe(true);
      if (zRes.success && hRes.ok) {
        expect(hRes.data).toEqual(zRes.data);
      }
    }

    const invalidCases: unknown[] = [
      null,
      { ...valid, dataUrl: "https://example.com/a.png" },
      { ...valid, dataUrl: `data:image/png;base64,${"A".repeat(MAX_BASE_DATA_URL_CHARS)}` },
      { ...valid, mimeType: "image/jpeg" },
      { ...valid, width: 1921 },
      { ...valid, cssWidth: 0 },
      { ...valid, dpr: 0 },
    ];

    for (const input of invalidCases) {
      expect(ScreenshotBaseSchema.safeParse(input).success).toBe(false);
      expect(parseScreenshotBase(input).ok).toBe(false);
    }
  });
});
