import type {
  ConsoleIssue,
  ConsoleIssueLevel,
  NormalizedRejection,
  RawConsoleEvent,
} from "@/contracts";
import {
  computeBasicConsoleFingerprint,
  extractAppFrames,
  normalizeConsoleMessage,
  upsertIngestedConsoleIssue,
} from "./dedupe-core";
import { stableHash } from "./stable-hash";
import { normalizeStack } from "./stack-normalize";

export { extractAppFrames, normalizeConsoleMessage };

export function computeRejectionFingerprint(
  name: string,
  message: string,
  normalizedFrames: readonly string[],
): string {
  const template = normalizeConsoleMessage(message);
  const top3 = normalizedFrames.slice(0, 3).join("|");
  return `rej:${stableHash(`${name}|${template}|${top3}`)}`;
}

export function computeConsoleFingerprint(
  level: ConsoleIssueLevel,
  message: string,
  frames: readonly string[],
  rejectionName?: string,
): string {
  if (level === "rejection") {
    const normalizedFrames = normalizeStack(frames, 6);
    return computeRejectionFingerprint(rejectionName ?? "Rejection", message, normalizedFrames);
  }
  return computeBasicConsoleFingerprint(level, message, frames);
}

export function upsertConsoleIssue(
  existing: readonly ConsoleIssue[],
  raw: RawConsoleEvent,
  nowMs?: number,
): ConsoleIssue[] {
  if (raw.level === "rejection") {
    const normalizedFrames = normalizeStack(raw.stackFrames, 6).slice(0, 5);
    const rejName = raw.rejection?.name ?? "Rejection";
    const fingerprint =
      raw.rejection?.fingerprint ??
      computeRejectionFingerprint(rejName, raw.message, normalizedFrames);
    return upsertIngestedConsoleIssue(
      existing,
      {
        ...raw,
        stackFrames: normalizedFrames,
        rejection: {
          name: rejName,
          nonError: raw.rejection?.nonError ?? false,
          fingerprint,
        },
      },
      nowMs,
    );
  }
  return upsertIngestedConsoleIssue(existing, raw, nowMs);
}

export function extractNormalizedRejections(
  issues: readonly ConsoleIssue[],
): NormalizedRejection[] {
  return issues
    .filter((issue) => issue.level === "rejection")
    .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
    .slice(0, 10)
    .map((issue) => ({
      fingerprint: issue.fingerprint,
      name: issue.rejection?.name ?? "Error",
      nonError: issue.rejection?.nonError ?? false,
      message: issue.message,
      frames: issue.topFrames.slice(0, 5),
      count: issue.count,
      firstAt: issue.firstAt,
      lastAt: issue.lastAt,
    }));
}
