import { describe, expect, test } from "bun:test";
import { createBridgeReceiver } from "@/capture/isolated/bridge-receiver";
import { validateMainBridgeEnvelope } from "@/capture/isolated/bridge-schema";
import { createConsoleAndNavHook, type ConsoleWindowLike } from "@/capture/main-world/console-hook";
import { coerceRejection } from "@/capture/main-world/rejection";
import { MainBridgeEnvelopeSchema, type MainBridgePayload } from "@/contracts";

describe("coerceRejection", () => {
  test("coerces Error instances with nonError: false and preserves stack", () => {
    const err = new TypeError("Cannot read properties of null");
    const res = coerceRejection(err);
    expect(res.name).toBe("TypeError");
    expect(res.message).toBe("Cannot read properties of null");
    expect(res.nonError).toBe(false);
    expect(typeof res.stack).toBe("string");
  });

  test("handles empty Error message safely", () => {
    const res = coerceRejection(new RangeError(""));
    expect(res.name).toBe("RangeError");
    expect(res.message.length).toBeGreaterThan(0);
    expect(res.nonError).toBe(false);
  });

  test("coerces non-Error strings, objects (including circular), null, and undefined with nonError: true", () => {
    expect(coerceRejection("boom string")).toEqual({
      name: "NonErrorRejection",
      message: "boom string",
      nonError: true,
    });

    const circular: Record<string, unknown> = { status: 503 };
    circular["self"] = circular;
    const objRes = coerceRejection(circular);
    expect(objRes.nonError).toBe(true);
    expect(objRes.name).toBe("NonErrorRejection");
    expect(objRes.message).toContain("503");
    expect(objRes.message).toContain("[Circular]");

    const namedObjRes = coerceRejection({ name: "CustomFail", message: "timed out" });
    expect(namedObjRes.nonError).toBe(true);
    expect(namedObjRes.name).toBe("CustomFail");
    expect(namedObjRes.message).toContain("timed out");

    const undefRes = coerceRejection(undefined);
    expect(undefRes.nonError).toBe(true);
    expect(undefRes.message).toBe("undefined");

    const nullRes = coerceRejection(null);
    expect(nullRes.nonError).toBe(true);
    expect(nullRes.message).toBe("null");
  });
});

describe("unhandledrejection capture & isolated enrichment", () => {
  test("redacts rejection reason at source and enriches normalized stack + fingerprint in isolated receiver", () => {
    const listeners = new Map<string, Array<(ev: Event) => void>>();
    const emitted: MainBridgePayload[] = [];
    const fakeWin: ConsoleWindowLike = {
      location: { href: "https://app.test/checkout" },
      addEventListener(type, listener) {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
      history: {
        pushState: () => undefined,
        replaceState: () => undefined,
      },
      consoleObj: {
        error: () => undefined,
        warn: () => undefined,
      },
    };

    const hook = createConsoleAndNavHook({
      targetWindow: fakeWin,
      emit: (p) => emitted.push(p),
      maskEmails: true,
    });
    hook.install();

    const makeError = (orderId: number, queryVer: number): Error => {
      const e = new TypeError(
        `Failed order ${orderId} for alice@example.com with Bearer secret_tok_123456`,
      );
      e.stack = [
        `TypeError: Failed order ${orderId}`,
        `    at submitOrder (https://app.test/assets/checkout.a1b2c3d4.js?v=${queryVer}:42:11)`,
        "    at onClick (https://app.test/assets/btn.11223344.js:10:5)",
        "    at invokeGuarded (https://app.test/node_modules/react-dom/cjs/react-dom.js:99:1)",
      ].join("\n");
      return e;
    };

    const rejListeners = listeners.get("unhandledrejection") ?? [];
    expect(rejListeners.length).toBe(1);

    rejListeners[0]?.({ reason: makeError(101, 1) } as unknown as Event);
    rejListeners[0]?.({ reason: makeError(202, 2) } as unknown as Event);
    rejListeners[0]?.({ reason: "string rejection alice@example.com" } as unknown as Event);

    expect(emitted.length).toBe(3);
    const first = emitted[0];
    expect(first?.type).toBe("CONSOLE_EVENT");
    if (first?.type === "CONSOLE_EVENT") {
      expect(first.event.level).toBe("rejection");
      expect(first.event.message).not.toContain("alice@example.com");
      expect(first.event.message).not.toContain("secret_tok_123456");
      expect(first.event.rejection).toEqual({ name: "TypeError", nonError: false });
    }

    const enrichedPayloads: MainBridgePayload[] = [];
    const receiver = createBridgeReceiver({
      expectedWindow: fakeWin,
      sessionId: "sess-1",
      channelToken: "tok_1234567890abcdef",
      onPayload: (p) => enrichedPayloads.push(p),
    });

    for (const payload of emitted) {
      const envelope = {
        __bugcontext: true as const,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload,
      };
      expect(MainBridgeEnvelopeSchema.safeParse(envelope).success).toBe(true);
      expect(validateMainBridgeEnvelope(envelope)).not.toBeNull();
      receiver.handleMessage({ source: fakeWin, data: envelope });
    }

    expect(enrichedPayloads.length).toBe(3);
    const e0 = enrichedPayloads[0];
    const e1 = enrichedPayloads[1];
    const e2 = enrichedPayloads[2];
    if (e0?.type === "CONSOLE_EVENT" && e1?.type === "CONSOLE_EVENT") {
      expect(e0.event.rejection?.fingerprint).toMatch(/^rej:[0-9a-f]{16}$/);
      expect(e0.event.rejection?.fingerprint).toBe(e1.event.rejection?.fingerprint);
      expect(e0.event.stackFrames).toEqual([
        "at submitOrder (/assets/checkout.[hash].js:42:11)",
        "at onClick (/assets/btn.[hash].js:10:5)",
      ]);
    }
    if (e2?.type === "CONSOLE_EVENT") {
      expect(e2.event.rejection?.nonError).toBe(true);
      expect(e2.event.rejection?.name).toBe("NonErrorRejection");
      expect(e2.event.message).not.toContain("alice@example.com");
      expect(e2.event.rejection?.fingerprint).toMatch(/^rej:[0-9a-f]{16}$/);
    }
  });
});
