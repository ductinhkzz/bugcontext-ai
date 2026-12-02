import { describe, expect, test } from "bun:test";
import { estimateTokens, truncateToChars } from "@/domain/token-budget";

describe("tokenBudget", () => {
  test("estimates tokens deterministically via Math.ceil(length / 4)", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });

  test("truncates strings cleanly to maxChars", () => {
    expect(truncateToChars("hello", 10)).toBe("hello");
    const out = truncateToChars("a".repeat(100), 30);
    expect(out.length).toBeLessThanOrEqual(30);
    expect(out).toContain("…");
  });
});
