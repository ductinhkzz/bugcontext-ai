import { describe, expect, test } from "bun:test";
import { createAnnotationStorageAdapter } from "@/adapters/annotation-storage";
import type { SessionStorageAreaLike } from "@/adapters/storage-session-reader";
import type { AnnotationRecord, ScreenshotBase } from "@/contracts";

function makeMemoryArea(): SessionStorageAreaLike & { raw: Record<string, unknown> } {
  const store: Record<string, unknown> = {};
  return {
    raw: store,
    async get(keys) {
      if (keys === null || keys === undefined) return { ...store };
      if (typeof keys === "string") return keys in store ? { [keys]: store[keys] } : {};
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (k in store) out[k] = store[k];
      }
      return out;
    },
    async set(items) {
      Object.assign(store, items);
    },
    async remove(keys) {
      const list = typeof keys === "string" ? [keys] : keys;
      for (const k of list) delete store[k];
    },
  };
}

function makeBase(sessionId: string): ScreenshotBase {
  return {
    sessionId,
    dataUrl:
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    mimeType: "image/png",
    width: 1280,
    height: 800,
    cssWidth: 1280,
    cssHeight: 800,
    dpr: 1,
    capturedAt: 1000,
  };
}

function makeRecord(sessionId: string, locked = false): AnnotationRecord {
  return {
    sessionId,
    doc: {
      version: 1,
      base: { width: 1280, height: 800, dpr: 1 },
      ops: [
        {
          type: "redact",
          id: "r1",
          rect: { x: 10, y: 10, width: 40, height: 24 },
          blockSize: 12,
        },
      ],
    },
    flattenedHash: null,
    locked,
    updatedAt: 2000,
  };
}

describe("AnnotationStorageAdapter", () => {
  test("saves and reads ScreenshotBase and AnnotationRecord, discarding stale sessionId", async () => {
    const area = makeMemoryArea();
    const adapter = createAnnotationStorageAdapter(area);

    expect((await adapter.saveScreenshotBase(1, makeBase("sess-1"))).ok).toBe(true);
    expect((await adapter.saveAnnotationRecord(1, makeRecord("sess-1"))).ok).toBe(true);

    const baseRes = await adapter.getScreenshotBase(1, "sess-1");
    expect(baseRes.ok && baseRes.value?.sessionId).toBe("sess-1");

    const recRes = await adapter.getAnnotationRecord(1, "sess-1");
    expect(recRes.ok && recRes.value?.doc.ops.length).toBe(1);

    // Reading with a newer sessionId discards and removes stale records
    const staleBase = await adapter.getScreenshotBase(1, "sess-2");
    expect(staleBase).toEqual({ ok: true, value: null });
    expect(area.raw["shotbase:1"]).toBeUndefined();

    const staleRec = await adapter.getAnnotationRecord(1, "sess-2");
    expect(staleRec).toEqual({ ok: true, value: null });
    expect(area.raw["annotation:1"]).toBeUndefined();
  });

  test("removes corrupt storage entries and returns STORAGE_CORRUPT", async () => {
    const area = makeMemoryArea();
    area.raw["shotbase:2"] = { bad: true };
    area.raw["annotation:2"] = { bad: true };
    const adapter = createAnnotationStorageAdapter(area);

    const baseRes = await adapter.getScreenshotBase(2, "sess-x");
    expect(baseRes.ok).toBe(false);
    if (!baseRes.ok) expect(baseRes.error.code).toBe("STORAGE_CORRUPT");
    expect(area.raw["shotbase:2"]).toBeUndefined();

    const recRes = await adapter.getAnnotationRecord(2, "sess-x");
    expect(recRes.ok).toBe(false);
    if (!recRes.ok) expect(recRes.error.code).toBe("STORAGE_CORRUPT");
    expect(area.raw["annotation:2"]).toBeUndefined();
  });

  test("INV-M2-5: lockAnnotationAfterRedactExport drops shotbase and prevents further edits for same session", async () => {
    const area = makeMemoryArea();
    const adapter = createAnnotationStorageAdapter(area);

    await adapter.saveScreenshotBase(3, makeBase("sess-3"));
    await adapter.saveAnnotationRecord(3, makeRecord("sess-3"));

    const lockRes = await adapter.lockAnnotationAfterRedactExport(3, "sess-3", "abcd1234abcd1234");
    expect(lockRes.ok).toBe(true);
    if (lockRes.ok) {
      expect(lockRes.value?.locked).toBe(true);
      expect(lockRes.value?.flattenedHash).toBe("abcd1234abcd1234");
    }
    expect(area.raw["shotbase:3"]).toBeUndefined();

    // Subsequent edits for the same sessionId are rejected once locked
    const editRes = await adapter.saveAnnotationRecord(3, makeRecord("sess-3", false));
    expect(editRes.ok).toBe(false);
    if (!editRes.ok) {
      expect(editRes.error.code).toBe("ANNOTATION_UNAVAILABLE");
    }

    // A new sessionId on the same tab can start fresh
    const newSessionRes = await adapter.saveAnnotationRecord(3, makeRecord("sess-4", false));
    expect(newSessionRes.ok).toBe(true);
  });
});
