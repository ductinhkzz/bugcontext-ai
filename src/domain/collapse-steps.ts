import type { ReproStep } from "@/contracts";

export function clampStepLimit(stepLimit: number): number {
  if (!Number.isFinite(stepLimit)) {
    return 30;
  }
  return Math.max(10, Math.min(100, Math.round(stepLimit)));
}

export function collapseSteps(steps: readonly ReproStep[], stepLimit = 30): ReproStep[] {
  const limit = clampStepLimit(stepLimit);
  const merged: ReproStep[] = [];

  for (const step of steps) {
    const prev = merged[merged.length - 1];
    if (prev && prev.target.primary === step.target.primary) {
      if (prev.kind === "click" && step.kind === "click") {
        merged[merged.length - 1] = {
          ...prev,
          at: Math.max(prev.at, step.at),
          repeatCount: prev.repeatCount + step.repeatCount,
        };
        continue;
      }
      if (prev.kind === "input" && step.kind === "input") {
        merged[merged.length - 1] = {
          ...step,
          seq: prev.seq,
          repeatCount: 1,
        };
        continue;
      }
    }
    merged.push({ ...step });
  }

  if (merged.length <= limit) {
    return merged;
  }
  return merged.slice(merged.length - limit);
}
