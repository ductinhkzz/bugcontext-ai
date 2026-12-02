import type { MainBridgePayload } from "@/contracts";
import { computeRejectionFingerprint } from "@/domain/dedupe";
import { normalizeStack } from "@/domain/stack-normalize";
import { validateMainBridgeEnvelope } from "./bridge-schema";

export type BridgeRejectReason = "INVALID_BRIDGE_MESSAGE" | "BRIDGE_RATE_LIMITED";

export interface BridgeReceiverOptions {
  readonly expectedWindow: unknown;
  readonly sessionId: string;
  readonly channelToken: string;
  readonly maxMessagesPerSecond?: number | undefined;
  readonly nowFn?: (() => number) | undefined;
  readonly onPayload: (payload: MainBridgePayload) => void;
  readonly onInvalid?: ((reason: BridgeRejectReason) => void) | undefined;
}

export interface BridgeMessageEventLike {
  readonly source: unknown;
  readonly data: unknown;
}

export interface BridgeReceiver {
  handleMessage: (event: BridgeMessageEventLike) => void;
  resetRateWindow: () => void;
}

const DEFAULT_RATE_LIMIT = 200;
const RATE_WINDOW_MS = 1000;

function isMarkedEnvelope(data: unknown): data is Record<string, unknown> {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as Record<string, unknown>)["__bugcontext"] === true
  );
}

export function createBridgeReceiver(opts: BridgeReceiverOptions): BridgeReceiver {
  const maxPerSec = opts.maxMessagesPerSecond ?? DEFAULT_RATE_LIMIT;
  const nowFn = opts.nowFn ?? Date.now;
  const timestamps: number[] = [];

  const pruneWindow = (now: number): void => {
    const cutoff = now - RATE_WINDOW_MS;
    while (timestamps.length > 0 && (timestamps[0] ?? 0) <= cutoff) {
      timestamps.shift();
    }
  };

  return {
    resetRateWindow(): void {
      timestamps.length = 0;
    },

    handleMessage(event: BridgeMessageEventLike): void {
      if (event.source !== opts.expectedWindow) {
        return;
      }

      if (!isMarkedEnvelope(event.data)) {
        return;
      }

      if (
        event.data["sessionId"] !== opts.sessionId ||
        event.data["channelToken"] !== opts.channelToken
      ) {
        opts.onInvalid?.("INVALID_BRIDGE_MESSAGE");
        return;
      }

      const now = nowFn();
      pruneWindow(now);
      if (timestamps.length >= maxPerSec) {
        opts.onInvalid?.("BRIDGE_RATE_LIMITED");
        return;
      }

      const parsed = validateMainBridgeEnvelope(event.data);
      if (!parsed) {
        opts.onInvalid?.("INVALID_BRIDGE_MESSAGE");
        return;
      }

      timestamps.push(now);
      if (parsed.payload.type === "CONSOLE_EVENT" && parsed.payload.event.level === "rejection") {
        const ev = parsed.payload.event;
        const normalizedFrames = normalizeStack(ev.stackFrames, 6).slice(0, 5);
        const rejName = ev.rejection?.name ?? "NonErrorRejection";
        const fingerprint =
          ev.rejection?.fingerprint ??
          computeRejectionFingerprint(rejName, ev.message, normalizedFrames);
        opts.onPayload({
          type: "CONSOLE_EVENT",
          event: {
            ...ev,
            stackFrames: normalizedFrames,
            rejection: {
              name: rejName,
              nonError: ev.rejection?.nonError ?? false,
              fingerprint,
            },
          },
        });
        return;
      }
      opts.onPayload(parsed.payload);
    },
  };
}
