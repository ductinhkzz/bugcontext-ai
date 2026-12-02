import { describe, expect, test } from "bun:test";
import { stableHash } from "@/domain/stable-hash";

describe("stableHash", () => {
  test("is deterministic, 16-char hex, and differentiates inputs", () => {
    const a1 = stableHash("TypeError|Cannot read|at foo (a.ts:1:2)");
    const a2 = stableHash("TypeError|Cannot read|at foo (a.ts:1:2)");
    const b = stableHash("TypeError|Cannot read|at bar (a.ts:1:2)");
    expect(a1).toBe(a2);
    expect(a1).toMatch(/^[0-9a-f]{16}$/);
    expect(a1).not.toBe(b);
  });
});
