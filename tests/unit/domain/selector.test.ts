import { describe, expect, test } from "bun:test";
import { isGeneratedId, rankElementCandidates } from "@/domain/selector";

describe("selector engine", () => {
  test("detects generated IDs", () => {
    expect(isGeneratedId(":r0:")).toBe(true);
    expect(isGeneratedId("btn-123456")).toBe(true);
    expect(isGeneratedId("a1b2c3d4e5")).toBe(true);
    expect(isGeneratedId("checkout-submit")).toBe(false);
  });

  test("ranks data-testid above all other candidates with <=2 fallbacks", () => {
    const ref = rankElementCandidates({
      tag: "BUTTON",
      testId: "place-order",
      testAttrName: "data-testid",
      ariaLabel: "Place order",
      role: "button",
      id: "checkout-btn",
      name: "orderBtn",
      visibleText: "Place order",
      cssPath: "main > form > button:nth-of-type(1)",
    });

    expect(ref.primary).toBe('[data-testid="place-order"]');
    expect(ref.fallbacks.length).toBeLessThanOrEqual(2);
    expect(ref.fallbacks[0]).toBe('button[aria-label="Place order"]');
    expect(ref.fallbacks[1]).toBe("#checkout-btn");
    expect(ref.tag).toBe("button");
  });

  test("skips generated IDs and falls back cleanly", () => {
    const ref = rankElementCandidates({
      tag: "input",
      id: ":r12:",
      name: "cardholder",
      cssPath: "form > div > input:nth-of-type(1)",
    });

    expect(ref.primary).toBe('input[name="cardholder"]');
    expect(ref.fallbacks).toEqual(["form > div > input:nth-of-type(1)"]);
  });

  test("redacts PII/secrets inside visibleText", () => {
    const ref = rankElementCandidates({
      tag: "a",
      visibleText: "Contact alice@acme.io",
      cssPath: "footer > a:nth-of-type(1)",
    });

    expect(ref.primary).not.toContain("alice@acme.io");
    expect(ref.primary).toContain("a***@a***.io");
  });
});
