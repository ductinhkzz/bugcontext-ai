import { describe, expect, test } from "bun:test";
import {
  parseBgToContentMessage,
  validateMainBridgeEnvelope,
} from "@/capture/isolated/bridge-schema";
import { BgToContentMessageSchema, MainBridgeEnvelopeSchema } from "@/contracts";

describe("bridgeSchema", () => {
  test("accepts valid NETWORK_FAILURE, CONSOLE_EVENT, NAV_EVENT, and HOOK_ERROR envelopes matching Zod", () => {
    const validEnvelopes = [
      {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload: {
          type: "NETWORK_FAILURE",
          event: {
            id: "req-1",
            at: 1000,
            source: "live",
            method: "POST",
            url: "https://app.test/api/pay",
            status: 500,
            durationMs: 42.5,
            kind: "http_error",
            requestHeaderNames: ["content-type"],
            correlation: { "x-request-id": "r-1" },
            redactions: 1,
          },
          redactionsByClass: { secret_field: 1 },
        },
      },
      {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload: {
          type: "CONSOLE_EVENT",
          event: {
            at: 2000,
            level: "error",
            message: "Boom",
            stackFrames: ["at app.ts:10"],
            redactionsByClass: {},
          },
        },
      },
      {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload: {
          type: "CONSOLE_EVENT",
          event: {
            at: 2500,
            level: "rejection",
            message: "Promise failed",
            stackFrames: ["at pay.ts:5"],
            redactionsByClass: {},
            rejection: {
              name: "TypeError",
              nonError: false,
            },
          },
        },
      },
      {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload: {
          type: "NAV_EVENT",
          event: {
            at: 3000,
            url: "https://app.test/checkout",
            trigger: "pushState",
          },
        },
      },
      {
        __bugcontext: true,
        sessionId: "sess-1",
        channelToken: "tok_1234567890abcdef",
        payload: {
          type: "HOOK_ERROR",
          at: 4000,
          message: "wrapper fallback",
        },
      },
    ];

    for (const env of validEnvelopes) {
      expect(MainBridgeEnvelopeSchema.safeParse(env).success).toBe(true);
      expect(validateMainBridgeEnvelope(env)).not.toBeNull();
    }
  });

  test("rejects malformed envelopes matching Zod", () => {
    const invalidEnvelopes = [
      { __bugcontext: false, sessionId: "s", channelToken: "tok_1234567890abcdef", payload: {} },
      {
        __bugcontext: true,
        sessionId: "s",
        channelToken: "short",
        payload: { type: "HOOK_ERROR", at: 1, message: "x" },
      },
      {
        __bugcontext: true,
        sessionId: "s",
        channelToken: "tok_1234567890abcdef",
        payload: { type: "UNKNOWN" },
      },
      {
        __bugcontext: true,
        sessionId: "s",
        channelToken: "tok_1234567890abcdef",
        payload: { type: "HOOK_ERROR", at: -1, message: "x" },
      },
    ];

    for (const env of invalidEnvelopes) {
      expect(MainBridgeEnvelopeSchema.safeParse(env).success).toBe(false);
      expect(validateMainBridgeEnvelope(env)).toBeNull();
    }
  });

  test("validates BgToContentMessage parity", () => {
    const valid = [
      { type: "START_PICKER" },
      { type: "CANCEL_PICKER" },
      { type: "HIDE_OVERLAY_FOR_CAPTURE" },
      { type: "RESTORE_OVERLAY_AFTER_CAPTURE" },
      { type: "STOP_CAPTURE" },
    ];
    for (const msg of valid) {
      expect(BgToContentMessageSchema.safeParse(msg).success).toBe(true);
      expect(parseBgToContentMessage(msg)).toEqual(
        msg as ReturnType<typeof parseBgToContentMessage>,
      );
    }
    expect(parseBgToContentMessage({ type: "BAD_MSG" })).toBeNull();
  });

  test("strips unexpected extra keys from NETWORK_FAILURE payloads", () => {
    const validated = validateMainBridgeEnvelope({
      __bugcontext: true,
      sessionId: "sess-1",
      channelToken: "tok_1234567890abcdef",
      payload: {
        type: "NETWORK_FAILURE",
        event: {
          id: "req-2",
          at: 1000,
          source: "live",
          method: "GET",
          url: "https://app.test/api/fail",
          status: 502,
          durationMs: 10,
          kind: "http_error",
          unexpectedHostProp: "should-not-survive",
        },
      },
    });
    expect(validated).not.toBeNull();
    if (validated && validated.payload.type === "NETWORK_FAILURE") {
      expect("unexpectedHostProp" in validated.payload.event).toBe(false);
    }
  });
});
