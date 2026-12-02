import type { RedactionClass, RedactionCounts } from "@/contracts";

/**
 * Merges two per-class redaction count maps by summing positive counts.
 */
export function mergeRedactionCounts(a: RedactionCounts, b: RedactionCounts): RedactionCounts {
  const out: RedactionCounts = { ...a };
  for (const [key, val] of Object.entries(b)) {
    if (typeof val === "number" && val > 0) {
      const cls = key as RedactionClass;
      out[cls] = (out[cls] ?? 0) + val;
    }
  }
  return out;
}

/**
 * Sums all redaction counts across classes.
 */
export function countRedactionTotal(counts: RedactionCounts): number {
  let sum = 0;
  for (const val of Object.values(counts)) {
    if (typeof val === "number") {
      sum += val;
    }
  }
  return sum;
}
