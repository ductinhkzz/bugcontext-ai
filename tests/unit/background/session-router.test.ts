import { describe, expect, test } from "bun:test";
import { createSettingsStorageAdapter } from "@/adapters/storage-local";
import {
  createSessionStorageAdapter,
  type SessionStorageAreaLike,
} from "@/adapters/storage-session";
import { readPickerState } from "@/adapters/storage-session-reader";
import { createCaptureHandler } from "@/background/capture-handler";
import { createSessionRouter } from "@/background/session-router";
import { err, BugContextError, ok } from "@/contracts";

function makeInMemorySessionStorage() {
  const store: Record<string, unknown> = {};
  const area: SessionStorageAreaLike = {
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
      const arr = typeof keys === "string" ? [keys] : keys;
      for (const k of arr) delete store[k];
    },
  };
  return { area, adapter: createSessionStorageAdapter(area) };
}

function makeInMemorySessionStorageAdapter() {
  return makeInMemorySessionStorage().adapter;
}

function makeInMemorySettingsStorage() {
  const store: Record<string, unknown> = {};
  return createSettingsStorageAdapter({
    async get(keys) {
      if (typeof keys === "string") return keys in store ? { [keys]: store[keys] } : {};
      return {};
    },
    async set(items) {
      Object.assign(store, items);
    },
  });
}

describe("sessionRouter", () => {
  test("arms on normal page, ingests batch, and transitions to PAUSED_NEEDS_REARM on cross-origin nav", async () => {
    const sessionStorage = makeInMemorySessionStorageAdapter();
    const settingsStorage = makeInMemorySettingsStorage();
    let shouldFailInject = false;

    const router = createSessionRouter({
      sessionStorage,
      settingsStorage,
      captureHandler: createCaptureHandler({ sessionStorage }),
      generateSessionId: () => "sess-123",
      generateChannelToken: () => "0".repeat(32),
      injectScripts: async () =>
        shouldFailInject
          ? err(
              new BugContextError({
                code: "RESTRICTED_PAGE",
                context: "background",
                message: "Cannot access contents of url",
              }),
            )
          : ok(undefined),
    });

    await router.handleActionClicked({
      id: 7,
      url: "https://app.test/cart",
      title: "Cart",
    });

    await router.handleRuntimeMessage(
      {
        type: "INGEST_BATCH",
        sessionId: "sess-123",
        steps: [
          {
            at: 1000,
            kind: "click",
            target: { primary: '[data-testid="checkout"]', fallbacks: [], tag: "button" },
            repeatCount: 1,
          },
        ],
        networkFailures: [],
        consoleEvents: [],
        hookErrors: 0,
        invalidBridgeMessages: 0,
        redactionsByClass: {},
      },
      7,
    );

    shouldFailInject = true;
    await router.handleTabUpdated(7, { status: "loading", url: "https://other.test" }, { id: 7 });

    const sessRes = await sessionStorage.getSession(7);
    expect(sessRes.ok).toBe(true);
    if (sessRes.ok && sessRes.value) {
      expect(sessRes.value.state).toBe("PAUSED_NEEDS_REARM");
      expect(sessRes.value.steps.length).toBe(1);
    }
  });

  test("records RESTRICTED_PAGE error on chrome:// pages", async () => {
    const sessionStorage = makeInMemorySessionStorageAdapter();
    const settingsStorage = makeInMemorySettingsStorage();

    const router = createSessionRouter({
      sessionStorage,
      settingsStorage,
      captureHandler: createCaptureHandler({ sessionStorage }),
    });

    await router.handleActionClicked({ id: 9, url: "chrome://settings" });
    const errNotice = await sessionStorage.getTabError(9);
    expect(errNotice?.code).toBe("RESTRICTED_PAGE");
  });

  test("GET_ACTIVE_TAB_STATUS treats undefined tab.url (ungranted activeTab) as S0, not RESTRICTED_PAGE", async () => {
    const sessionStorage = makeInMemorySessionStorageAdapter();
    const settingsStorage = makeInMemorySettingsStorage();

    const router = createSessionRouter({
      sessionStorage,
      settingsStorage,
      captureHandler: createCaptureHandler({ sessionStorage }),
      tabsApi: {
        queryActive: async () => ({ id: 12, url: undefined }),
        sendMessage: async () => ({ ok: true }),
      },
    });

    const res = await router.handleRuntimeMessage({ type: "GET_ACTIVE_TAB_STATUS" });
    expect(res).toEqual({ ok: true, activeTabId: 12 });
  });

  test("tracks START_ELEMENT_PICKER, PICKER_CANCELLED, and ELEMENT_PICKED in pickerState", async () => {
    const { area, adapter: sessionStorage } = makeInMemorySessionStorage();
    const settingsStorage = makeInMemorySettingsStorage();

    const router = createSessionRouter({
      sessionStorage,
      settingsStorage,
      captureHandler: createCaptureHandler({ sessionStorage }),
      generateSessionId: () => "sess-pick",
      generateChannelToken: () => "1".repeat(32),
      injectScripts: async () => ok(undefined),
      tabsApi: {
        queryActive: async () => ({ id: 15, url: "https://app.test" }),
        sendMessage: async () => ({ ok: true }),
      },
    });

    await router.handleActionClicked({ id: 15, url: "https://app.test" });
    await router.handleRuntimeMessage({ type: "START_ELEMENT_PICKER", tabId: 15 });
    expect((await readPickerState(15, area))?.active).toBe(true);

    await router.handleRuntimeMessage({ type: "PICKER_CANCELLED", sessionId: "sess-pick" }, 15);
    const cancelledState = await readPickerState(15, area);
    expect(cancelledState?.active).toBe(false);
    expect(cancelledState?.reason).toBe("cancelled");

    await router.handleRuntimeMessage({ type: "START_ELEMENT_PICKER", tabId: 15 });
    expect((await readPickerState(15, area))?.active).toBe(true);

    await router.handleRuntimeMessage(
      {
        type: "ELEMENT_PICKED",
        sessionId: "sess-pick",
        element: { primary: '[data-testid="submit"]', fallbacks: [], tag: "button" },
      },
      15,
    );
    const pickedState = await readPickerState(15, area);
    expect(pickedState?.active).toBe(false);
    expect(pickedState?.reason).toBe("picked");
  });

  test("ELEMENT_PICKED triggers non-blocking framework probe only when includeFrameworkContext is true", async () => {
    const sessionStorage = makeInMemorySessionStorageAdapter();
    const settingsStorage = makeInMemorySettingsStorage();
    const probeCalls: Array<{
      tabId: number;
      sessionId: string;
      includeFrameworkContext: boolean;
    }> = [];

    const router = createSessionRouter({
      sessionStorage,
      settingsStorage,
      captureHandler: createCaptureHandler({ sessionStorage }),
      generateSessionId: () => "sess-probe",
      generateChannelToken: () => "2".repeat(32),
      injectScripts: async () => ok(undefined),
      probeRunner: {
        async runProbeForPick(params) {
          probeCalls.push({
            tabId: params.tabId,
            sessionId: params.sessionId,
            includeFrameworkContext: params.includeFrameworkContext,
          });
          return null;
        },
      },
    });

    await router.handleActionClicked({ id: 18, url: "https://app.test" });
    await router.handleRuntimeMessage(
      {
        type: "ELEMENT_PICKED",
        sessionId: "sess-probe",
        element: { primary: "#submit", fallbacks: [], tag: "button" },
      },
      18,
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(probeCalls.length).toBe(1);
    expect(probeCalls[0]).toEqual({
      tabId: 18,
      sessionId: "sess-probe",
      includeFrameworkContext: true,
    });

    await settingsStorage.saveSettings({ includeFrameworkContext: false });
    await router.handleRuntimeMessage(
      {
        type: "ELEMENT_PICKED",
        sessionId: "sess-probe",
        element: { primary: "#submit", fallbacks: [], tag: "button" },
      },
      18,
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(probeCalls.length).toBe(1);
  });
});
