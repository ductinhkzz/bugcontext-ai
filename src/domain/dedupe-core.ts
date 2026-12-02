import type { ConsoleIssue, ConsoleIssueLevel, RawConsoleEvent } from "@/contracts";

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const HEX_RE = /\b(?:0x)?[0-9a-f]{6,}\b/gi;
const QUOTED_RE = /"[^"\n]*"|'[^'\n]*'/g;
const NUMBER_RE = /\b\d+(?:\.\d+)?\b/g;

const IGNORED_FRAME_PATTERNS = [
  "node_modules",
  "chunk-",
  "webpack-internal",
  "react-dom",
  "chrome-extension://",
];

export function normalizeConsoleMessage(message: string): string {
  return message
    .replace(UUID_RE, "<uuid>")
    .replace(QUOTED_RE, "<str>")
    .replace(HEX_RE, "<hex>")
    .replace(NUMBER_RE, "<num>")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractAppFrames(frames: readonly string[]): string[] {
  const filtered: string[] = [];
  for (const raw of frames) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const lower = trimmed.toLowerCase();
    const ignored = IGNORED_FRAME_PATTERNS.some((pat) => lower.includes(pat));
    if (!ignored) {
      filtered.push(trimmed.slice(0, 300));
    }
    if (filtered.length >= 5) {
      break;
    }
  }
  return filtered;
}

export function computeBasicConsoleFingerprint(
  level: ConsoleIssueLevel,
  message: string,
  frames: readonly string[],
): string {
  const normalized = normalizeConsoleMessage(message);
  const topAppFrame = extractAppFrames(frames)[0] ?? "noframe";
  return `${level}|${normalized}|${topAppFrame}`.slice(0, 256);
}

/**
 * Lightweight console issue upsert for already-enriched batches from ISOLATED world
 * (which already normalize rejection frames and attach `rejection.fingerprint`),
 * keeping `stack-normalize.ts` out of the Service Worker startup bundle.
 */
export function upsertIngestedConsoleIssue(
  existing: readonly ConsoleIssue[],
  raw: RawConsoleEvent,
  nowMs?: number,
): ConsoleIssue[] {
  const eventAt = raw.at ?? nowMs ?? 0;
  const appFrames =
    raw.level === "rejection" ? raw.stackFrames.slice(0, 5) : extractAppFrames(raw.stackFrames);
  const fingerprint =
    raw.rejection?.fingerprint ??
    computeBasicConsoleFingerprint(raw.level, raw.message, raw.stackFrames);

  let rawRedactions = 0;
  for (const val of Object.values(raw.redactionsByClass)) {
    if (typeof val === "number") {
      rawRedactions += val;
    }
  }

  const next = [...existing];
  const idx = next.findIndex((item) => item.fingerprint === fingerprint);
  if (idx === -1) {
    next.push({
      fingerprint,
      level: raw.level,
      message: raw.message.slice(0, 2000),
      topFrames: appFrames,
      count: 1,
      firstAt: eventAt,
      lastAt: eventAt,
      redactions: rawRedactions,
      ...(raw.rejection
        ? {
            rejection: {
              name: raw.rejection.name,
              nonError: raw.rejection.nonError,
            },
          }
        : {}),
    });
    return next;
  }

  const current = next[idx];
  if (!current) {
    return next;
  }

  next[idx] = {
    ...current,
    count: current.count + 1,
    firstAt: Math.min(current.firstAt, eventAt),
    lastAt: Math.max(current.lastAt, eventAt),
    topFrames: current.topFrames.length > 0 ? current.topFrames : appFrames,
    redactions: current.redactions + rawRedactions,
    ...(current.rejection
      ? { rejection: current.rejection }
      : raw.rejection
        ? { rejection: { name: raw.rejection.name, nonError: raw.rejection.nonError } }
        : {}),
  };
  return next;
}
