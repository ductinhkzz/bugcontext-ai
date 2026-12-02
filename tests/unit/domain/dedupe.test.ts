import { describe, expect, test } from "bun:test";
import {
  computeConsoleFingerprint,
  extractAppFrames,
  normalizeConsoleMessage,
  upsertConsoleIssue,
} from "@/domain/dedupe";
import type { ConsoleIssue } from "@/contracts";

describe("console deduplication", () => {
  test("normalizes UUIDs, hex IDs, numbers, and quoted strings", () => {
    const normalized = normalizeConsoleMessage(
      "Failed order 550e8400-e29b-41d4-a716-446655440000 trace deadbeef1234 code 500 for 'user_1'",
    );
    expect(normalized).toBe("Failed order <uuid> trace <hex> code <num> for <str>");
  });

  test("filters framework and extension stack frames and caps at 5", () => {
    const frames = extractAppFrames([
      "at renderWithHooks (node_modules/react-dom/cjs/react-dom.development.js:12:3)",
      "at chunk-ABC123.js:1:200",
      "at chrome-extension://abcdef/capture.js:10:2",
      "at webpack-internal:///./node_modules/foo/index.js:1:1",
      "at CheckoutForm (src/components/checkout.tsx:42:11)",
      "at submitOrder (src/api/orders.ts:18:5)",
      "at f3 (src/a.ts:1:1)",
      "at f4 (src/b.ts:1:1)",
      "at f5 (src/c.ts:1:1)",
      "at f6 (src/d.ts:1:1)",
    ]);
    expect(frames.length).toBe(5);
    expect(frames[0]).toContain("CheckoutForm");
  });

  test("merges duplicate issues while preserving firstAt and incrementing count", () => {
    const existing: ConsoleIssue[] = [];
    const first = upsertConsoleIssue(existing, {
      at: 1000,
      level: "error",
      message: "Request failed for id 123",
      stackFrames: ["at submitOrder (src/orders.ts:12:4)"],
      redactionsByClass: {},
    });
    const second = upsertConsoleIssue(first, {
      at: 2500,
      level: "error",
      message: "Request failed for id 456",
      stackFrames: ["at submitOrder (src/orders.ts:12:4)"],
      redactionsByClass: { jwt: 1 },
    });

    expect(second.length).toBe(1);
    expect(second[0]?.count).toBe(2);
    expect(second[0]?.firstAt).toBe(1000);
    expect(second[0]?.lastAt).toBe(2500);
    expect(second[0]?.redactions).toBe(1);
    expect(second[0]?.fingerprint).toBe(
      computeConsoleFingerprint("error", "Request failed for id 123", [
        "at submitOrder (src/orders.ts:12:4)",
      ]),
    );
  });
});
