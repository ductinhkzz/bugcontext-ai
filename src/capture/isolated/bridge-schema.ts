import type {
  BgToContentMessage,
  ConsoleIssueLevel,
  MainBridgeEnvelope,
  MainBridgePayload,
  NetworkFailure,
} from "@/contracts";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

function isBoundedString(v: unknown, min: number, max: number): v is string {
  return typeof v === "string" && v.length >= min && v.length <= max;
}

function isCountsRecord(v: unknown): v is Record<string, number> {
  if (v === undefined) return true;
  if (!isPlainObject(v)) return false;
  for (const val of Object.values(v)) {
    if (!isNonNegInt(val)) return false;
  }
  return true;
}

function isStringRecord(v: unknown, maxValLen: number): v is Record<string, string> {
  if (v === undefined) return true;
  if (!isPlainObject(v)) return false;
  for (const val of Object.values(v)) {
    if (typeof val !== "string" || val.length > maxValLen) return false;
  }
  return true;
}

function isStringArray(v: unknown, maxItems: number, maxLen: number): v is string[] {
  if (v === undefined) return true;
  if (!Array.isArray(v) || v.length > maxItems) return false;
  return v.every((item) => typeof item === "string" && item.length <= maxLen);
}

const CONSOLE_LEVELS = new Set<string>(["error", "warn", "uncaught", "rejection"]);
const NAV_TRIGGERS = new Set<string>(["pushState", "replaceState", "popstate", "hashchange"]);
const NET_SOURCES = new Set<string>(["live", "backfill"]);
const NET_KINDS = new Set<string>(["http_error", "network_error", "aborted"]);
const BODY_OMITTED = new Set<string>(["binary", "too_large", "unreadable", "backfill"]);

function validateNetworkFailure(raw: unknown): NetworkFailure | null {
  if (!isPlainObject(raw)) return null;
  if (
    !isBoundedString(raw["id"], 1, 64) ||
    !isNonNegInt(raw["at"]) ||
    typeof raw["source"] !== "string" ||
    !NET_SOURCES.has(raw["source"]) ||
    !isBoundedString(raw["method"], 1, 16) ||
    !isBoundedString(raw["url"], 1, 2048) ||
    !isNonNegInt(raw["status"]) ||
    raw["status"] > 599 ||
    typeof raw["durationMs"] !== "number" ||
    !Number.isFinite(raw["durationMs"]) ||
    raw["durationMs"] < 0 ||
    typeof raw["kind"] !== "string" ||
    !NET_KINDS.has(raw["kind"])
  ) {
    return null;
  }
  if (raw["statusText"] !== undefined && !isBoundedString(raw["statusText"], 0, 128)) return null;
  if (!isStringArray(raw["requestHeaderNames"], 32, 64)) return null;
  if (raw["requestBody"] !== undefined && !isBoundedString(raw["requestBody"], 0, 2048)) {
    return null;
  }
  if (raw["responseBody"] !== undefined && !isBoundedString(raw["responseBody"], 0, 4096)) {
    return null;
  }
  if (!isStringRecord(raw["correlation"], 256)) return null;
  if (
    raw["bodyOmitted"] !== undefined &&
    (typeof raw["bodyOmitted"] !== "string" || !BODY_OMITTED.has(raw["bodyOmitted"]))
  ) {
    return null;
  }
  if (raw["redactions"] !== undefined && !isNonNegInt(raw["redactions"])) return null;

  return {
    id: raw["id"] as string,
    at: raw["at"] as number,
    source: raw["source"] as NetworkFailure["source"],
    method: raw["method"] as string,
    url: raw["url"] as string,
    status: raw["status"] as number,
    ...(typeof raw["statusText"] === "string" ? { statusText: raw["statusText"] } : {}),
    durationMs: raw["durationMs"] as number,
    kind: raw["kind"] as NetworkFailure["kind"],
    requestHeaderNames: Array.isArray(raw["requestHeaderNames"])
      ? [...(raw["requestHeaderNames"] as string[])]
      : [],
    ...(typeof raw["requestBody"] === "string" ? { requestBody: raw["requestBody"] } : {}),
    ...(typeof raw["responseBody"] === "string" ? { responseBody: raw["responseBody"] } : {}),
    correlation: isPlainObject(raw["correlation"])
      ? { ...(raw["correlation"] as Record<string, string>) }
      : {},
    ...(typeof raw["bodyOmitted"] === "string"
      ? { bodyOmitted: raw["bodyOmitted"] as NonNullable<NetworkFailure["bodyOmitted"]> }
      : {}),
    redactions: typeof raw["redactions"] === "number" ? raw["redactions"] : 0,
  };
}

export function validateMainBridgePayload(raw: unknown): MainBridgePayload | null {
  if (!isPlainObject(raw) || typeof raw["type"] !== "string") {
    return null;
  }

  switch (raw["type"]) {
    case "NETWORK_FAILURE": {
      const ev = validateNetworkFailure(raw["event"]);
      if (!ev || !isCountsRecord(raw["redactionsByClass"])) return null;
      return {
        type: "NETWORK_FAILURE",
        event: ev,
        redactionsByClass: (raw["redactionsByClass"] as Record<string, number> | undefined) ?? {},
      };
    }
    case "CONSOLE_EVENT": {
      const ev = raw["event"];
      if (!isPlainObject(ev)) return null;
      if (
        !isNonNegInt(ev["at"]) ||
        typeof ev["level"] !== "string" ||
        !CONSOLE_LEVELS.has(ev["level"]) ||
        !isBoundedString(ev["message"], 1, 2000) ||
        !isStringArray(ev["stackFrames"], 12, 300) ||
        !isCountsRecord(ev["redactionsByClass"])
      ) {
        return null;
      }
      let rejection:
        | {
            readonly name: string;
            readonly nonError: boolean;
            readonly fingerprint?: string;
          }
        | undefined;
      if (ev["rejection"] !== undefined) {
        const rej = ev["rejection"];
        if (
          !isPlainObject(rej) ||
          !isBoundedString(rej["name"], 1, 64) ||
          typeof rej["nonError"] !== "boolean" ||
          (rej["fingerprint"] !== undefined && !isBoundedString(rej["fingerprint"], 1, 256))
        ) {
          return null;
        }
        rejection = {
          name: rej["name"],
          nonError: rej["nonError"],
          ...(typeof rej["fingerprint"] === "string" ? { fingerprint: rej["fingerprint"] } : {}),
        };
      }
      return {
        type: "CONSOLE_EVENT",
        event: {
          at: ev["at"],
          level: ev["level"] as ConsoleIssueLevel,
          message: ev["message"],
          stackFrames: (ev["stackFrames"] as string[] | undefined) ?? [],
          redactionsByClass: (ev["redactionsByClass"] as Record<string, number> | undefined) ?? {},
          ...(rejection ? { rejection } : {}),
        },
      };
    }
    case "NAV_EVENT": {
      const ev = raw["event"];
      if (!isPlainObject(ev)) return null;
      if (
        !isNonNegInt(ev["at"]) ||
        !isBoundedString(ev["url"], 1, 2048) ||
        typeof ev["trigger"] !== "string" ||
        !NAV_TRIGGERS.has(ev["trigger"])
      ) {
        return null;
      }
      return {
        type: "NAV_EVENT",
        event: {
          at: ev["at"],
          url: ev["url"],
          trigger: ev["trigger"] as "pushState" | "replaceState" | "popstate" | "hashchange",
        },
      };
    }
    case "HOOK_ERROR": {
      if (!isNonNegInt(raw["at"]) || !isBoundedString(raw["message"], 1, 300)) {
        return null;
      }
      return {
        type: "HOOK_ERROR",
        at: raw["at"],
        message: raw["message"],
      };
    }
    default:
      return null;
  }
}

export function validateMainBridgeEnvelope(raw: unknown): MainBridgeEnvelope | null {
  if (!isPlainObject(raw) || raw["__bugcontext"] !== true) {
    return null;
  }
  if (!isBoundedString(raw["sessionId"], 1, 64) || !isBoundedString(raw["channelToken"], 16, 128)) {
    return null;
  }
  const payload = validateMainBridgePayload(raw["payload"]);
  if (!payload) {
    return null;
  }
  return {
    __bugcontext: true,
    sessionId: raw["sessionId"],
    channelToken: raw["channelToken"],
    payload,
  };
}

const BG_TO_CONTENT_TYPES = new Set<BgToContentMessage["type"]>([
  "START_PICKER",
  "CANCEL_PICKER",
  "HIDE_OVERLAY_FOR_CAPTURE",
  "RESTORE_OVERLAY_AFTER_CAPTURE",
  "STOP_CAPTURE",
]);

export function parseBgToContentMessage(raw: unknown): BgToContentMessage | null {
  if (!isPlainObject(raw) || typeof raw["type"] !== "string") {
    return null;
  }
  if (!BG_TO_CONTENT_TYPES.has(raw["type"] as BgToContentMessage["type"])) {
    return null;
  }
  return { type: raw["type"] as BgToContentMessage["type"] };
}
