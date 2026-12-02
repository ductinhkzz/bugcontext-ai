import type { AnnotationRecord, FrameworkContext, Result, ScreenshotBase } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import { parseAnnotationRecord, parseScreenshotBase } from "@/contracts/runtime-validators-extras";
import {
  annotationStorageKey,
  isSessionExtraKey,
  readFrameworkContext,
  shotbaseStorageKey,
} from "./session-extras-keys";
import { SOFT_QUOTA_CEILING_BYTES } from "./storage-session";
import { getDefaultSessionArea, type SessionStorageAreaLike } from "./storage-session-reader";

export interface AnnotationStorageAdapter {
  getScreenshotBase: (
    tabId: number,
    sessionId: string,
  ) => Promise<Result<ScreenshotBase | null, BugContextError>>;
  saveScreenshotBase: (
    tabId: number,
    base: ScreenshotBase,
  ) => Promise<Result<void, BugContextError>>;
  deleteScreenshotBase: (tabId: number) => Promise<void>;
  getAnnotationRecord: (
    tabId: number,
    sessionId: string,
  ) => Promise<Result<AnnotationRecord | null, BugContextError>>;
  saveAnnotationRecord: (
    tabId: number,
    record: AnnotationRecord,
  ) => Promise<Result<void, BugContextError>>;
  lockAnnotationAfterRedactExport: (
    tabId: number,
    sessionId: string,
    flattenedHash: string,
  ) => Promise<Result<AnnotationRecord | null, BugContextError>>;
  clearTabAnnotations: (tabId: number) => Promise<void>;
  getFrameworkContext: (tabId: number, sessionId: string) => Promise<FrameworkContext | null>;
}

function isQuotaError(error: unknown): boolean {
  const msg = unknownToErrorMessage(error).toLowerCase();
  return msg.includes("quota") || msg.includes("quota_bytes");
}

function estimateStorageBytes(entries: Record<string, unknown>): number {
  let total = 0;
  for (const [k, v] of Object.entries(entries)) {
    if (k.startsWith("session:") || isSessionExtraKey(k)) {
      total += JSON.stringify(v).length;
    }
  }
  return total;
}

/**
 * Panel-only writer for `shotbase:<tabId>` (<= 3 MB) and `annotation:<tabId>` (<= 256 KB).
 */
export function createAnnotationStorageAdapter(
  storageArea: SessionStorageAreaLike = getDefaultSessionArea(),
): AnnotationStorageAdapter {
  const evictOtherTabShotbases = async (keepTabId: number): Promise<void> => {
    const all = await storageArea.get(null);
    if (estimateStorageBytes(all) <= SOFT_QUOTA_CEILING_BYTES) {
      return;
    }
    const candidates: Array<{ tabId: number; key: string; capturedAt: number }> = [];
    for (const [k, v] of Object.entries(all)) {
      if (!k.startsWith("shotbase:")) continue;
      const tabId = Number(k.slice("shotbase:".length));
      if (!Number.isInteger(tabId) || tabId === keepTabId) continue;
      const capturedAt =
        typeof v === "object" &&
        v !== null &&
        typeof (v as Record<string, unknown>)["capturedAt"] === "number"
          ? ((v as Record<string, unknown>)["capturedAt"] as number)
          : 0;
      candidates.push({ tabId, key: k, capturedAt });
    }
    candidates.sort((a, b) => a.capturedAt - b.capturedAt);
    for (const victim of candidates) {
      await storageArea.remove([victim.key, annotationStorageKey(victim.tabId)]);
      delete all[victim.key];
      delete all[annotationStorageKey(victim.tabId)];
      if (estimateStorageBytes(all) <= SOFT_QUOTA_CEILING_BYTES) {
        break;
      }
    }
  };

  const getScreenshotBase = async (
    tabId: number,
    sessionId: string,
  ): Promise<Result<ScreenshotBase | null, BugContextError>> => {
    try {
      const key = shotbaseStorageKey(tabId);
      const data = await storageArea.get(key);
      const raw = data[key];
      if (raw === undefined) {
        return ok(null);
      }
      const parsed = parseScreenshotBase(raw);
      if (!parsed.ok) {
        await storageArea.remove(key);
        return err(
          new BugContextError({
            code: "STORAGE_CORRUPT",
            context: "adapter",
            message: `ScreenshotBase for tab ${tabId} was corrupt and cleared.`,
            causeDetail: parsed.message,
          }),
        );
      }
      if (parsed.data.sessionId !== sessionId) {
        await storageArea.remove(key);
        return ok(null);
      }
      return ok(parsed.data);
    } catch (error) {
      return err(
        new BugContextError({
          code: "STORAGE_CORRUPT",
          context: "adapter",
          message: `Failed reading ScreenshotBase: ${unknownToErrorMessage(error)}`,
        }),
      );
    }
  };

  const getAnnotationRecord = async (
    tabId: number,
    sessionId: string,
  ): Promise<Result<AnnotationRecord | null, BugContextError>> => {
    try {
      const key = annotationStorageKey(tabId);
      const data = await storageArea.get(key);
      const raw = data[key];
      if (raw === undefined) {
        return ok(null);
      }
      const parsed = parseAnnotationRecord(raw);
      if (!parsed.ok) {
        await storageArea.remove(key);
        return err(
          new BugContextError({
            code: "STORAGE_CORRUPT",
            context: "adapter",
            message: `AnnotationRecord for tab ${tabId} was corrupt and cleared.`,
            causeDetail: parsed.message,
          }),
        );
      }
      if (parsed.data.sessionId !== sessionId) {
        await storageArea.remove(key);
        return ok(null);
      }
      return ok(parsed.data);
    } catch (error) {
      return err(
        new BugContextError({
          code: "STORAGE_CORRUPT",
          context: "adapter",
          message: `Failed reading AnnotationRecord: ${unknownToErrorMessage(error)}`,
        }),
      );
    }
  };

  return {
    getScreenshotBase,

    async saveScreenshotBase(tabId, base) {
      const parsed = parseScreenshotBase(base);
      if (!parsed.ok) {
        return err(
          new BugContextError({
            code: "ANNOTATION_UNAVAILABLE",
            context: "adapter",
            message: parsed.message,
          }),
        );
      }
      try {
        await evictOtherTabShotbases(tabId);
        await storageArea.set({ [shotbaseStorageKey(tabId)]: parsed.data });
        return ok(undefined);
      } catch (error) {
        return err(
          new BugContextError({
            code: isQuotaError(error) ? "QUOTA_EXCEEDED" : "STORAGE_CORRUPT",
            context: "adapter",
            message: `Failed saving ScreenshotBase: ${unknownToErrorMessage(error)}`,
          }),
        );
      }
    },

    async deleteScreenshotBase(tabId) {
      await storageArea.remove(shotbaseStorageKey(tabId));
    },

    getAnnotationRecord,

    async saveAnnotationRecord(tabId, record) {
      const parsed = parseAnnotationRecord(record);
      if (!parsed.ok) {
        return err(
          new BugContextError({
            code: "STORAGE_CORRUPT",
            context: "adapter",
            message: parsed.message,
          }),
        );
      }

      const existing = await getAnnotationRecord(tabId, parsed.data.sessionId);
      if (existing.ok && existing.value?.locked) {
        return err(
          new BugContextError({
            code: "ANNOTATION_UNAVAILABLE",
            context: "adapter",
            message: "AnnotationRecord is locked after exporting redacted screenshot.",
          }),
        );
      }

      try {
        await storageArea.set({ [annotationStorageKey(tabId)]: parsed.data });
        return ok(undefined);
      } catch (error) {
        return err(
          new BugContextError({
            code: isQuotaError(error) ? "QUOTA_EXCEEDED" : "STORAGE_CORRUPT",
            context: "adapter",
            message: `Failed saving AnnotationRecord: ${unknownToErrorMessage(error)}`,
          }),
        );
      }
    },

    async lockAnnotationAfterRedactExport(tabId, sessionId, flattenedHash) {
      await storageArea.remove(shotbaseStorageKey(tabId));
      const existing = await getAnnotationRecord(tabId, sessionId);
      if (!existing.ok) {
        return existing;
      }
      if (!existing.value) {
        return ok(null);
      }
      const lockedRecord: AnnotationRecord = {
        ...existing.value,
        flattenedHash,
        locked: true,
        updatedAt: Date.now(),
      };
      await storageArea.set({ [annotationStorageKey(tabId)]: lockedRecord });
      return ok(lockedRecord);
    },

    async clearTabAnnotations(tabId) {
      await storageArea.remove([shotbaseStorageKey(tabId), annotationStorageKey(tabId)]);
    },

    getFrameworkContext: (tabId, sessionId) => readFrameworkContext(tabId, sessionId, storageArea),
  };
}
