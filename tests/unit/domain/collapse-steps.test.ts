import { describe, expect, test } from "bun:test";
import { collapseSteps } from "@/domain/collapse-steps";
import type { ReproStep } from "@/contracts";

function makeStep(
  seq: number,
  kind: ReproStep["kind"],
  primary: string,
  at = seq * 100,
): ReproStep {
  return {
    seq,
    at,
    kind,
    target: {
      primary,
      fallbacks: [],
      tag: kind === "input" ? "input" : "button",
    },
    repeatCount: 1,
  };
}

describe("collapseSteps", () => {
  test("merges consecutive identical clicks into repeatCount", () => {
    const steps = [
      makeStep(1, "click", '[data-testid="pay"]', 100),
      makeStep(2, "click", '[data-testid="pay"]', 200),
      makeStep(3, "click", '[data-testid="pay"]', 300),
    ];
    const collapsed = collapseSteps(steps, 30);
    expect(collapsed.length).toBe(1);
    expect(collapsed[0]?.repeatCount).toBe(3);
    expect(collapsed[0]?.at).toBe(300);
  });

  test("coalesces consecutive input bursts on same target", () => {
    const steps = [
      makeStep(1, "input", '[name="email"]', 100),
      makeStep(2, "input", '[name="email"]', 250),
      makeStep(3, "click", '[data-testid="submit"]', 400),
    ];
    const collapsed = collapseSteps(steps, 30);
    expect(collapsed.length).toBe(2);
    expect(collapsed[0]?.kind).toBe("input");
    expect(collapsed[0]?.at).toBe(250);
    expect(collapsed[0]?.repeatCount).toBe(1);
  });

  test("keeps newest stepLimit steps within 10..100", () => {
    const steps = Array.from({ length: 25 }, (_, i) =>
      makeStep(i + 1, "click", `[data-testid="b-${i + 1}"]`),
    );
    const collapsed = collapseSteps(steps, 10);
    expect(collapsed.length).toBe(10);
    expect(collapsed[0]?.seq).toBe(16);
    expect(collapsed[9]?.seq).toBe(25);
  });
});
