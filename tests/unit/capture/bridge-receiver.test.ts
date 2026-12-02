import { describe, expect, test } from "bun:test";
import { createBridgeReceiver } from "@/capture/isolated/bridge-receiver";
import type { MainBridgePayload } from "@/contracts";

describe("bridgeReceiver", () => {
  const validPayload: MainBridgePayload = {
    type: "HOOK_ERROR",
    at: 1000,
    message: "fetch wrapper fallback",
  };

  test("accepts valid envelope from same window with matching sessionId and channelToken", () => {
    const accepted: MainBridgePayload[] = [];
    let invalid = 0;
    const winRef = {};

    const receiver = createBridgeReceiver({
      expectedWindow: winRef,
      sessionId: "sess-1",
      channelToken: "tok_1234567890abcdef",
      onPayload: (p) => accepted.push(p),
      onInvalid: () => {
        invalid += 1;
      },
    });

    receiver.handleMessage({
      source: winRef,
      data: {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload: validPayload,
      },
    });

    expect(accepted.length).toBe(1);
    expect(invalid).toBe(0);
  });

  test("drops wrong channelToken, wrong source, or malformed payload", () => {
    const accepted: MainBridgePayload[] = [];
    let invalid = 0;
    const winRef = {};

    const receiver = createBridgeReceiver({
      expectedWindow: winRef,
      sessionId: "sess-1",
      channelToken: "tok_1234567890abcdef",
      onPayload: (p) => accepted.push(p),
      onInvalid: () => {
        invalid += 1;
      },
    });

    // Wrong source
    receiver.handleMessage({
      source: {},
      data: {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload: validPayload,
      },
    });

    // Wrong token
    receiver.handleMessage({
      source: winRef,
      data: {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "wrong_token_0000000",
        payload: validPayload,
      },
    });

    // Malformed payload
    receiver.handleMessage({
      source: winRef,
      data: {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload: { type: "UNKNOWN_TYPE" },
      },
    });

    expect(accepted.length).toBe(0);
    expect(invalid).toBe(2); // wrong source is ignored silently; matching marker + bad token/payload counts invalid
  });

  test("enforces 200 msg/s rate limit cleanly", () => {
    const accepted: MainBridgePayload[] = [];
    let rateLimited = 0;
    const winRef = {};

    const receiver = createBridgeReceiver({
      expectedWindow: winRef,
      sessionId: "sess-1",
      channelToken: "tok_1234567890abcdef",
      nowFn: () => 5000,
      onPayload: (p) => accepted.push(p),
      onInvalid: (reason) => {
        if (reason === "BRIDGE_RATE_LIMITED") {
          rateLimited += 1;
        }
      },
    });

    for (let i = 0; i < 250; i++) {
      receiver.handleMessage({
        source: winRef,
        data: {
          __bugcontext: true,
          sessionId: "sess-1",
          channelToken: "tok_1234567890abcdef",
          payload: validPayload,
        },
      });
    }

    expect(accepted.length).toBe(200);
    expect(rateLimited).toBe(50);
  });
});
