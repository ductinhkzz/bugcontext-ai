import type { ProbeDocumentLike } from "./types";

const ROOT_CANDIDATES = ["#root", "#app", "#__next", "[data-reactroot]", "[data-v-app]"] as const;

export function detectRootHint(doc: ProbeDocumentLike): string | undefined {
  for (const selector of ROOT_CANDIDATES) {
    try {
      if (doc.querySelector(selector) !== null) {
        return selector;
      }
    } catch {
      // Ignore invalid selector or hostile page getters
    }
  }
  return undefined;
}
