import { describe, expect, test } from "bun:test";
import {
  annotationStorageKey,
  clearSessionExtras,
  frameworkStorageKey,
  isSessionExtraKey,
  readFrameworkContext,
  saveFrameworkContext,
  shotbaseStorageKey,
} from "@/adapters/session-extras-keys";
import {
  createSessionStorageAdapter,
  SOFT_QUOTA_CEILING_BYTES,
  type SessionStorageAreaLike,
} from "@/adapters/storage-session";
import type { FrameworkContext } from "@/contracts";
import { createEmptySession } from "@/domain/session-reducer";

function makeMemoryArea(
  initial: Record<string, unknown> = {},
): SessionStorageAreaLike & { raw: Record<string, unknown> } {
  const store: Record<string, unknown> = { ...initial };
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

function makeFrameworkCtx(sessionId: string): FrameworkContext {
  return {
    version: 1,
    sessionId,
    probedAt: 1000,
    status: "detected",
    framework: "react",
    frameworkVersion: "19.3.1",
    componentChain: ["PayButton", "CheckoutForm"],
    stateKeys: ["disabled"],
    rootSelector: "#root",
    redactions: 0,
  };
}

describe("session-extras-keys & storage-session integration", () => {
  test("computes disjoint keys and identifies extra keys accurately", () => {
    expect(shotbaseStorageKey(7)).toBe("shotbase:7");
    expect(annotationStorageKey(7)).toBe("annotation:7");
    expect(frameworkStorageKey(7)).toBe("framework:7");
    expect(isSessionExtraKey("shotbase:7")).toBe(true);
    expect(isSessionExtraKey("annotation:7")).toBe(true);
    expect(isSessionExtraKey("framework:7")).toBe(true);
    expect(isSessionExtraKey("session:7")).toBe(false);
  });

  test("saves framework context <= 2 KB and discards stale sessionId on read", async () => {
    const area = makeMemoryArea();
    const ctx = makeFrameworkCtx("sess-new");
    const saveRes = await saveFrameworkContext(5, ctx, area);
    expect(saveRes.ok).toBe(true);

    const hit = await readFrameworkContext(5, "sess-new", area);
    expect(hit).toEqual(ctx);

    const stale = await readFrameworkContext(5, "sess-other", area);
    expect(stale).toBeNull();
    expect(area.raw["framework:5"]).toBeUndefined();
  });

  test("clearSessionExtras and SessionStorageAdapter.clearSession remove all tab extras", async () => {
    const area = makeMemoryArea({
      "shotbase:3": { sessionId: "s3" },
      "annotation:3": { sessionId: "s3" },
      "framework:3": makeFrameworkCtx("s3"),
    });
    await clearSessionExtras(3, area);
    expect(area.raw["shotbase:3"]).toBeUndefined();
    expect(area.raw["annotation:3"]).toBeUndefined();
    expect(area.raw["framework:3"]).toBeUndefined();

    const env = {
      url: "https://app.test",
      title: "App",
      userAgent: "Chrome",
      viewport: { width: 1280, height: 800 },
      dpr: 1,
      locale: "en-US",
      timezone: "UTC",
      colorScheme: "light" as const,
      capturedAt: "2026-12-02T00:00:00.000Z",
      iframesCaptured: false as const,
    };
    const adapter = createSessionStorageAdapter(area);
    await adapter.saveSession(
      createEmptySession({
        sessionId: "s4",
        tabId: 4,
        origin: "https://app.test",
        startedAt: 1,
        env,
      }),
    );
    area.raw["shotbase:4"] = { dummy: true };
    area.raw["annotation:4"] = { dummy: true };
    area.raw["framework:4"] = makeFrameworkCtx("s4");

    await adapter.clearSession(4);
    expect(area.raw["session:4"]).toBeUndefined();
    expect(area.raw["shotbase:4"]).toBeUndefined();
    expect(area.raw["annotation:4"]).toBeUndefined();
    expect(area.raw["framework:4"]).toBeUndefined();
  });

  test("quota guard counts session extras and clears victim tab extras on LRU eviction", async () => {
    const halfQuota = Math.floor(SOFT_QUOTA_CEILING_BYTES / 2) + 50_000;
    const env = {
      url: "https://app.test",
      title: "App",
      userAgent: "Chrome",
      viewport: { width: 1280, height: 800 },
      dpr: 1,
      locale: "en-US",
      timezone: "UTC",
      colorScheme: "light" as const,
      capturedAt: "2026-12-02T00:00:00.000Z",
      iframesCaptured: false as const,
    };
    const oldSession = createEmptySession({
      sessionId: "s10",
      tabId: 10,
      origin: "https://app.test",
      startedAt: 100,
      env,
    });
    const area = makeMemoryArea({
      activeTabId: 20,
      "session:10": oldSession,
      "shotbase:10": {
        sessionId: "s10",
        dataUrl: `data:image/png;base64,${"A".repeat(halfQuota)}`,
      },
      "annotation:10": { sessionId: "s10" },
      "framework:10": makeFrameworkCtx("s10"),
    });
    const adapter = createSessionStorageAdapter(area);

    const activeSession = {
      ...createEmptySession({
        sessionId: "s20",
        tabId: 20,
        origin: "https://app.test",
        startedAt: 200,
        env,
      }),
      origin: "x".repeat(halfQuota),
    };
    const res = await adapter.saveSession(activeSession);
    expect(res.ok).toBe(true);
    expect(area.raw["session:10"]).toBeUndefined();
    expect(area.raw["shotbase:10"]).toBeUndefined();
    expect(area.raw["annotation:10"]).toBeUndefined();
    expect(area.raw["framework:10"]).toBeUndefined();
  });
});
