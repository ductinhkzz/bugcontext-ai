import type { FrameworkContext, Result } from "@/contracts";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import { parseFrameworkContext } from "@/contracts/runtime-validators-extras";
import { getDefaultSessionArea, type SessionStorageAreaLike } from "./storage-session-reader";

export const SHOTBASE_KEY_PREFIX = "shotbase:";
export const ANNOTATION_KEY_PREFIX = "annotation:";
export const FRAMEWORK_KEY_PREFIX = "framework:";
export const MAX_FRAMEWORK_BYTES = 2048;

export function shotbaseStorageKey(tabId: number): string {
  return `${SHOTBASE_KEY_PREFIX}${tabId}`;
}

export function annotationStorageKey(tabId: number): string {
  return `${ANNOTATION_KEY_PREFIX}${tabId}`;
}

export function frameworkStorageKey(tabId: number): string {
  return `${FRAMEWORK_KEY_PREFIX}${tabId}`;
}

export function isSessionExtraKey(key: string): boolean {
  return (
    key.startsWith(SHOTBASE_KEY_PREFIX) ||
    key.startsWith(ANNOTATION_KEY_PREFIX) ||
    key.startsWith(FRAMEWORK_KEY_PREFIX)
  );
}

export function extraKeysForTab(tabId: number): [string, string, string] {
  return [shotbaseStorageKey(tabId), annotationStorageKey(tabId), frameworkStorageKey(tabId)];
}

export async function clearSessionExtras(
  tabId: number,
  storageArea: SessionStorageAreaLike = getDefaultSessionArea(),
): Promise<void> {
  await storageArea.remove(extraKeysForTab(tabId));
}

/**
 * SW-only writer for `framework:<tabId>` (<= 2 KB).
 */
export async function saveFrameworkContext(
  tabId: number,
  ctx: FrameworkContext,
  storageArea: SessionStorageAreaLike = getDefaultSessionArea(),
): Promise<Result<void, BugContextError>> {
  const failProbe = (message: string) =>
    err(new BugContextError({ code: "PROBE_FAILED", context: "adapter", message }));
  const parsed = parseFrameworkContext(ctx, ctx.sessionId);
  if (!parsed) return failProbe("Invalid framework context");

  let candidate: FrameworkContext = parsed;
  const overCap = (v: FrameworkContext) => JSON.stringify(v).length > MAX_FRAMEWORK_BYTES;
  if (overCap(candidate)) {
    candidate = {
      ...candidate,
      componentChain: candidate.componentChain.slice(0, 4),
      stateKeys: candidate.stateKeys.slice(0, 4),
    };
    if (overCap(candidate)) return failProbe("Framework context > 2 KB");
  }

  await storageArea.set({ [frameworkStorageKey(tabId)]: candidate });
  return ok(undefined);
}

export async function readFrameworkContext(
  tabId: number,
  expectedSessionId: string,
  storageArea: SessionStorageAreaLike = getDefaultSessionArea(),
): Promise<FrameworkContext | null> {
  const key = frameworkStorageKey(tabId);
  const data = await storageArea.get(key);
  const raw = data[key];
  if (raw === undefined) {
    return null;
  }
  const parsed = parseFrameworkContext(raw, expectedSessionId);
  if (!parsed) {
    await storageArea.remove(key);
    return null;
  }
  return parsed;
}
