import type { FrameworkContext } from "@/contracts";
import { readNextContext } from "./next-reader";
import { readReactContext } from "./react-reader";
import { detectRootHint } from "./root-hint";
import {
  isProbeRecord,
  PROBE_RUN_SYMBOL,
  type ProbeDocumentLike,
  type ProbeEnvLike,
  type ProbeRecord,
  type ProbeTargetRect,
  type ProbeWindowLike,
} from "./types";
import { readVueContext } from "./vue-reader";

function locateTargetElement(
  doc: ProbeDocumentLike,
  selectors: readonly string[],
  rect?: ProbeTargetRect,
): ProbeRecord | null {
  for (const selector of selectors) {
    if (!selector) {
      continue;
    }
    try {
      const matched = doc.querySelector(selector);
      if (isProbeRecord(matched)) {
        return matched;
      }
    } catch {
      // Text selectors like `button "Submit"` throw SyntaxError in querySelector; continue
    }
  }

  if (rect && typeof doc.elementFromPoint === "function") {
    try {
      const cx = rect.x + rect.width / 2;
      const cy = rect.y + rect.height / 2;
      if (Number.isFinite(cx) && Number.isFinite(cy)) {
        const hit = doc.elementFromPoint(cx, cy);
        if (isProbeRecord(hit)) {
          return hit;
        }
      }
    } catch {
      // Ignore elementFromPoint errors
    }
  }

  return null;
}

export function probeFramework(
  sessionId: string,
  selectors: readonly string[] = [],
  rect?: ProbeTargetRect,
  env: ProbeEnvLike = {},
): FrameworkContext {
  const nowFn = env.nowFn ?? Date.now;
  const probedAt = nowFn();

  try {
    const doc = env.doc ?? (typeof document !== "undefined" ? document : undefined);
    const win: ProbeWindowLike | undefined =
      env.win ?? (typeof window !== "undefined" ? window : undefined);

    if (!doc || !win) {
      return {
        version: 1,
        sessionId,
        probedAt,
        status: "error",
        framework: "unknown",
        componentChain: [],
        stateKeys: [],
        redactions: 0,
      };
    }

    const rootSelector = detectRootHint(doc);
    const nextjs = readNextContext(doc, win);
    const target = locateTargetElement(doc, selectors, rect);

    if (!target) {
      return {
        version: 1,
        sessionId,
        probedAt,
        status: "element_not_found",
        framework: "unknown",
        componentChain: [],
        stateKeys: [],
        ...(rootSelector ? { rootSelector } : {}),
        ...(nextjs ? { nextjs } : {}),
        redactions: 0,
      };
    }

    const detected = readReactContext(target, win) ?? readVueContext(target, doc);
    const componentChain = detected ? [...detected.componentChain] : [];
    const stateKeys = detected ? [...detected.stateKeys] : [];
    const effectiveFramework =
      detected && componentChain.length > 0 ? detected.framework : "unknown";

    return {
      version: 1,
      sessionId,
      probedAt,
      status: effectiveFramework === "unknown" ? "unknown" : "detected",
      framework: effectiveFramework,
      ...(detected?.frameworkVersion ? { frameworkVersion: detected.frameworkVersion } : {}),
      componentChain,
      stateKeys,
      ...(rootSelector ? { rootSelector } : {}),
      ...(nextjs ? { nextjs } : {}),
      redactions: 0,
    };
  } catch {
    return {
      version: 1,
      sessionId,
      probedAt,
      status: "error",
      framework: "unknown",
      componentChain: [],
      stateKeys: [],
      redactions: 0,
    };
  }
}

(globalThis as Record<symbol, unknown>)[PROBE_RUN_SYMBOL] = probeFramework;
