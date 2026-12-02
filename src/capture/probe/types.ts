import type { BoundingRect, FrameworkKind } from "@/contracts";

export const PROBE_RUN_SYMBOL = Symbol.for("bugcontext.runFrameworkProbe");
export const MAX_WALK_HOPS = 12;
export const MAX_COMPONENT_CHAIN = 8;
export const MAX_STATE_KEYS = 10;

export type ProbeRecord = Record<string, unknown>;

export interface ProbeDocumentLike {
  querySelector: (selector: string) => unknown;
  getElementById: (id: string) => unknown;
  elementFromPoint?: ((x: number, y: number) => unknown) | undefined;
}

export interface ProbeWindowLike {
  readonly location?: { readonly pathname?: string | undefined } | undefined;
  readonly next?: unknown;
  readonly __NEXT_DATA__?: unknown;
  readonly __REACT_DEVTOOLS_GLOBAL_HOOK__?: unknown;
  readonly postMessage?: unknown;
}

export interface ProbeEnvLike {
  readonly doc?: ProbeDocumentLike | undefined;
  readonly win?: ProbeWindowLike | undefined;
  readonly nowFn?: (() => number) | undefined;
}

export interface FrameworkReaderResult {
  readonly framework: FrameworkKind;
  readonly frameworkVersion?: string | undefined;
  readonly componentChain: readonly string[];
  readonly stateKeys: readonly string[];
}

export function isProbeRecord(value: unknown): value is ProbeRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Filters out minified 1-2 char bundler identifiers and generic anonymous placeholders
 * so production builds degrade cleanly to "unknown" instead of emitting noise.
 */
export function isReadableComponentName(name: unknown): name is string {
  if (typeof name !== "string") {
    return false;
  }
  const trimmed = name.trim();
  if (trimmed.length < 3 || trimmed.length > 64) {
    return false;
  }
  if (/^[a-z]$|^[A-Za-z0-9]{1,2}$/.test(trimmed) || trimmed === "Anonymous") {
    return false;
  }
  return true;
}

/**
 * Enumerates key names only without ever reading property values.
 */
export function collectKeyNames(
  source: unknown,
  out: string[],
  maxKeys = MAX_STATE_KEYS,
  ignore?: (key: string) => boolean,
): void {
  if (!isProbeRecord(source) || out.length >= maxKeys) {
    return;
  }
  const seen = new Set(out);
  for (const key of Object.keys(source)) {
    if (out.length >= maxKeys) {
      break;
    }
    if (!key || key.length > 64 || seen.has(key) || (ignore && ignore(key))) {
      continue;
    }
    seen.add(key);
    out.push(key);
  }
}

export type ProbeTargetRect = BoundingRect | null | undefined;
