import type { MainBridgeEnvelope, MainBridgePayload } from "@/contracts";

export interface BridgeConfig {
  sessionId: string;
  channelToken: string;
  maskEmails: boolean;
}

export type PayloadEmitter = (payload: MainBridgePayload) => void;

export function createBridgeEmitter(getConfig: () => BridgeConfig | null): PayloadEmitter {
  return (payload: MainBridgePayload) => {
    const cfg = getConfig();
    if (!cfg) {
      return;
    }
    const envelope: MainBridgeEnvelope = {
      __bugcontext: true,
      sessionId: cfg.sessionId,
      channelToken: cfg.channelToken,
      payload,
    };
    const targetOrigin =
      typeof window !== "undefined" && window.location && window.location.origin !== "null"
        ? window.location.origin
        : "*";
    if (typeof window !== "undefined" && typeof window.postMessage === "function") {
      window.postMessage(envelope, targetOrigin);
    }
  };
}
