import { describe, expect, test } from "bun:test";
import { createNetworkHook } from "@/capture/main-world/network-hook";
import type { MainBridgePayload } from "@/contracts";

describe("networkHook", () => {
  test("emits redacted NETWORK_FAILURE on 500 responses and ignores 200 responses", async () => {
    const emitted: MainBridgePayload[] = [];
    const fakeGlobal: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    } = {
      fetch: async (input: RequestInfo | URL): Promise<Response> => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/ok")) {
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "fail", client_secret: "raw-secret" }), {
          status: 500,
          statusText: "Internal Server Error",
          headers: {
            "content-type": "application/json",
            "x-request-id": "req-123",
            "set-cookie": "sid=topsecret",
          },
        });
      },
    };

    const controller = createNetworkHook({
      targetWindow: fakeGlobal,
      emit: (p) => emitted.push(p),
      maskEmails: true,
    });
    controller.install();

    const okRes = await fakeGlobal.fetch("https://app.test/ok");
    expect(okRes.status).toBe(200);
    expect(emitted.length).toBe(0);

    const errRes = await fakeGlobal.fetch("https://app.test/pay?token=abc123", {
      method: "POST",
      headers: { Authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.sig12345" },
      body: JSON.stringify({ password: "hunter2" }),
    } as RequestInit);
    expect(errRes.status).toBe(500);

    // Wait a microtask for response.clone().text()
    await new Promise((r) => setTimeout(r, 15));

    expect(emitted.length).toBe(1);
    const first = emitted[0];
    expect(first?.type).toBe("NETWORK_FAILURE");
    if (first?.type === "NETWORK_FAILURE") {
      expect(first.event.url).not.toContain("abc123");
      expect(first.event.requestBody).not.toContain("hunter2");
      expect(first.event.responseBody).not.toContain("raw-secret");
      expect(first.event.requestHeaderNames).toEqual(["authorization"]);
      expect(first.event.correlation["x-request-id"]).toBe("req-123");
      expect(first.event.correlation["set-cookie"]).toBeUndefined();
    }
  });

  test("falls through to original fetch and emits HOOK_ERROR if internal hook throws", async () => {
    const emitted: MainBridgePayload[] = [];
    const fakeGlobal: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    } = {
      fetch: async (): Promise<Response> => new Response("ok", { status: 200 }),
    };

    const controller = createNetworkHook({
      targetWindow: fakeGlobal,
      emit: (p) => emitted.push(p),
      maskEmails: true,
      forceHookThrowForTest: true,
    });
    controller.install();

    const res = await fakeGlobal.fetch("https://app.test/ok");
    expect(res.status).toBe(200);
    expect(emitted.some((e) => e.type === "HOOK_ERROR")).toBe(true);
  });

  test("keeps synchronous fetch wrapper overhead <= 0.5 ms p95", async () => {
    const fakeGlobal: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    } = {
      fetch: async (): Promise<Response> => new Response("ok", { status: 200 }),
    };
    const controller = createNetworkHook({
      targetWindow: fakeGlobal,
      emit: () => undefined,
      maskEmails: true,
    });
    controller.install();

    const samples: number[] = [];
    for (let i = 0; i < 60; i++) {
      const t0 = performance.now();
      const p = fakeGlobal.fetch("https://app.test/ping");
      const dt = performance.now() - t0;
      samples.push(dt);
      await p;
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)] ?? 0;
    expect(p95).toBeLessThanOrEqual(0.5);
  });
});
