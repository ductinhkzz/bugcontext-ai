const INTERNAL_FRAME_PATTERNS = [
  "node_modules",
  "react-dom",
  "react/cjs",
  "scheduler/",
  "next/dist",
  "@vue/",
  "vue.esm",
  "vue.runtime",
  "chrome-extension://",
  "chunk-",
] as const;

const V8_FRAME_RE = /^\s*at\s+(?:(.+?)\s+\((.+?):(\d+):(\d+)\)|(.+?):(\d+):(\d+))\s*$/;
const FF_FRAME_RE = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/;
const CHUNK_HASH_RE = /([.-])[0-9a-f]{6,16}(?=\.(?:m?js|ts|tsx|jsx)\b)/gi;

function cleanLocation(rawLoc: string): string {
  let loc = rawLoc.trim();
  loc = loc.replace(/^webpack-internal:\/\/\/(?:\([^)]*\)\/)?/, "");
  loc = loc.replace(/^webpack:\/\/[^/]*\//, "");
  loc = loc.replace(/^https?:\/\/[^/]+/, "");
  const qIdx = loc.indexOf("?");
  if (qIdx !== -1) {
    loc = loc.slice(0, qIdx);
  }
  const hIdx = loc.indexOf("#");
  if (hIdx !== -1) {
    loc = loc.slice(0, hIdx);
  }
  loc = loc.replace(CHUNK_HASH_RE, "$1[hash]");
  return loc || "<anonymous>";
}

function isInternalFrame(raw: string): boolean {
  const lower = raw.toLowerCase();
  return INTERNAL_FRAME_PATTERNS.some((pat) => lower.includes(pat));
}

export function normalizeStackFrame(rawLine: string): string | null {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed === "Error" || /^[A-Za-z]*Error:/.test(trimmed)) {
    return null;
  }
  const v8 = V8_FRAME_RE.exec(trimmed);
  if (v8) {
    if (v8[2] && v8[3] && v8[4]) {
      const fn = v8[1]?.trim() || "<anonymous>";
      return `at ${fn} (${cleanLocation(v8[2])}:${v8[3]}:${v8[4]})`.slice(0, 300);
    }
    if (v8[5] && v8[6] && v8[7]) {
      return `at <anonymous> (${cleanLocation(v8[5])}:${v8[6]}:${v8[7]})`.slice(0, 300);
    }
  }
  const ff = FF_FRAME_RE.exec(trimmed);
  if (ff && ff[2] && ff[3] && ff[4]) {
    const fn = ff[1]?.trim() || "<anonymous>";
    return `at ${fn} (${cleanLocation(ff[2])}:${ff[3]}:${ff[4]})`.slice(0, 300);
  }
  return cleanLocation(trimmed).slice(0, 300);
}

/**
 * Normalizes a JS stack into up to `maxFrames` (default 6) frames.
 * Strips origin/query/hash, folds webpack/vite chunk hashes, and drops framework/node_modules
 * frames once at least one user-code frame has been seen.
 */
export function normalizeStack(stack: string | readonly string[], maxFrames = 6): string[] {
  const lines = typeof stack === "string" ? stack.split("\n") : stack;
  const out: string[] = [];
  let sawUserFrame = false;

  for (const line of lines) {
    if (out.length >= maxFrames) break;
    const normalized = normalizeStackFrame(line);
    if (!normalized) continue;
    const internal = isInternalFrame(line) || isInternalFrame(normalized);
    if (internal && sawUserFrame) {
      continue;
    }
    if (!internal) {
      sawUserFrame = true;
    }
    out.push(normalized);
  }

  return out;
}
