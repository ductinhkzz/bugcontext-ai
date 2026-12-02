import { describe, expect, test } from "bun:test";
import { readFrameworkContext } from "@/adapters/session-extras-keys";
import type { SessionStorageAreaLike } from "@/adapters/storage-session-reader";
import { createFrameworkProbeRunner } from "@/background/framework-probe-runner";
import { injectFrameworkProbe, type ProbeScriptingApiLike } from "@/background/injector";
import type { DiagnosticsEntry, ElementRef, FrameworkContext } from "@/contracts";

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

const SAMPLE_EL: ElementRef = {
  primary: '[data-testid="pay"]',
  fallbacks: ["button"],
  tag: "button",
  rect: { x: 10, y: 20, width: 100, height: 40 },
};

describe("framework-probe-runner & injectFrameworkProbe", () => {
  test("injectFrameworkProbe executes 2-step MAIN-world files + func and returns raw result", async () => {
    const calls: unknown[] = [];
    const expected: FrameworkContext = {
      version: 1,
      sessionId: "sess-1",
      probedAt: 1000,
      status: "detected",
      framework: "react",
      componentChain: ["PayButton"],
      stateKeys: ["disabled"],
      redactions: 0,
    };

    const scripting: ProbeScriptingApiLike = {
      async executeScript(injection) {
        calls.push(injection);
        if ("func" in injection) {
          return [{ result: expected }];
        }
        return [];
      },
    };

    const res = await injectFrameworkProbe({
      tabId: 12,
      sessionId: "sess-1",
      selectors: [SAMPLE_EL.primary],
      rect: SAMPLE_EL.rect,
      url: "https://app.test/pay",
      scripting,
    });

    expect(res.ok).toBe(true);
    expect(calls.length).toBe(2);
    if (res.ok) {
      expect(res.value).toEqual(expected);
    }
  });

  test("skips probe injection completely when includeFrameworkContext is false", async () => {
    const area = makeMemoryArea();
    let called = false;
    const runner = createFrameworkProbeRunner({
      storageArea: area,
      scripting: {
        async executeScript() {
          called = true;
          return [];
        },
      },
    });

    const out = await runner.runProbeForPick({
      tabId: 1,
      sessionId: "sess-1",
      element: SAMPLE_EL,
      includeFrameworkContext: false,
      url: "https://app.test",
    });

    expect(out).toBeNull();
    expect(called).toBe(false);
    expect(area.raw["framework:1"]).toBeUndefined();
  });

  test("validates probe payload via parseFrameworkContext and rejects sessionId mismatch", async () => {
    const area = makeMemoryArea();
    const diags: DiagnosticsEntry[] = [];
    const validCtx: FrameworkContext = {
      version: 1,
      sessionId: "sess-ok",
      probedAt: 1234,
      status: "detected",
      framework: "vue",
      componentChain: ["PayButton"],
      stateKeys: ["amount"],
      redactions: 0,
    };

    let payloadToReturn: unknown = validCtx;
    const runner = createFrameworkProbeRunner({
      storageArea: area,
      scripting: {
        async executeScript(inj) {
          return "func" in inj ? [{ result: payloadToReturn }] : [];
        },
      },
      onDiagnostic: async (_tabId, entry) => {
        diags.push(entry);
      },
    });

    const okCtx = await runner.runProbeForPick({
      tabId: 9,
      sessionId: "sess-ok",
      element: SAMPLE_EL,
      includeFrameworkContext: true,
      url: "https://app.test",
    });
    expect(okCtx).toEqual(validCtx);
    expect(await readFrameworkContext(9, "sess-ok", area)).toEqual(validCtx);

    // Tampered sessionId is rejected cleanly with PROBE_FAILED diagnostic
    payloadToReturn = { ...validCtx, sessionId: "sess-evil" };
    const badCtx = await runner.runProbeForPick({
      tabId: 10,
      sessionId: "sess-ok",
      element: SAMPLE_EL,
      includeFrameworkContext: true,
      url: "https://app.test",
    });
    expect(badCtx).toBeNull();
    expect(area.raw["framework:10"]).toBeUndefined();
    expect(diags.some((d) => d.code === "PROBE_FAILED")).toBe(true);
  });
});
