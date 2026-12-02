import { describe, expect, test } from "bun:test";
import {
  createSessionStorageAdapter,
  SOFT_QUOTA_CEILING_BYTES,
  type SessionStorageAreaLike,
} from "@/adapters/storage-session";
import { DEFAULT_EXTENSION_SETTINGS } from "@/contracts";
import { createEmptySession } from "@/domain/session-reducer";

function makeMemorySessionArea(
  initial: Record<string, unknown> = {},
): SessionStorageAreaLike & { raw: Record<string, unknown> } {
  const store: Record<string, unknown> = { ...initial };
  return {
    raw: store,
    async get(keys) {
      if (keys === null || keys === undefined) {
        return { ...store };
      }
      if (typeof keys === "string") {
        return keys in store ? { [keys]: store[keys] } : {};
      }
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
      for (const k of list) {
        delete store[k];
      }
    },
  };
}

function makeSession(tabId: number, lastActivityAt: number) {
  const s = createEmptySession({
    sessionId: `sess-${tabId}`,
    tabId,
    origin: "https://app.test",
    startedAt: lastActivityAt,
    env: {
      url: "https://app.test/checkout",
      title: "Checkout",
      userAgent: "Chrome",
      viewport: { width: 1280, height: 800 },
      dpr: 1,
      locale: "en-US",
      timezone: "UTC",
      colorScheme: "light",
      capturedAt: "2026-12-02T00:00:00.000Z",
      iframesCaptured: false,
    },
  });
  return { ...s, lastActivityAt };
}

describe("SessionStorageAdapter", () => {
  test("serializes concurrent per-tab writes via mutex without losing updates", async () => {
    const area = makeMemorySessionArea();
    const adapter = createSessionStorageAdapter(area);
    await adapter.saveSession(makeSession(1, 1000));

    await Promise.all([
      adapter.appendBatch(
        1,
        {
          type: "INGEST_BATCH",
          sessionId: "sess-1",
          steps: [
            {
              at: 1001,
              kind: "click",
              target: { primary: "#btn-1", fallbacks: [], tag: "button" },
              repeatCount: 1,
            },
          ],
          networkFailures: [],
          consoleEvents: [],
          hookErrors: 0,
          invalidBridgeMessages: 0,
          redactionsByClass: {},
        },
        DEFAULT_EXTENSION_SETTINGS,
      ),
      adapter.setSelectedElement(1, {
        primary: '[data-testid="pay"]',
        fallbacks: [],
        tag: "button",
      }),
    ]);

    const res = await adapter.getSession(1);
    expect(res.ok).toBe(true);
    if (res.ok && res.value) {
      expect(res.value.steps.length).toBe(1);
      expect(res.value.selectedElement?.primary).toBe('[data-testid="pay"]');
    }
  });

  test("evicts oldest inactive tab session when exceeding soft quota ceiling", async () => {
    const hugeText = "x".repeat(Math.floor(SOFT_QUOTA_CEILING_BYTES / 2) + 50_000);
    const oldInactive = {
      ...makeSession(10, 100),
      networkFailures: [
        {
          id: "n-old",
          at: 100,
          source: "live" as const,
          method: "GET",
          url: "https://app.test/a",
          status: 500,
          durationMs: 10,
          kind: "http_error" as const,
          requestHeaderNames: [],
          correlation: {},
          redactions: 0,
          responseBody: hugeText.slice(0, 4000),
        },
      ],
    };
    const area = makeMemorySessionArea({
      activeTabId: 20,
      "session:10": oldInactive,
      "session:11": { ...makeSession(11, 200), origin: hugeText },
    });
    const adapter = createSessionStorageAdapter(area);

    const active = { ...makeSession(20, 300), origin: hugeText };
    const saveRes = await adapter.saveSession(active);
    expect(saveRes.ok).toBe(true);
    expect(area.raw["session:10"]).toBeUndefined();
    expect(area.raw["session:20"]).toBeDefined();
  });
});
