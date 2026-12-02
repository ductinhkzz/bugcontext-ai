import { describe, expect, test } from "bun:test";
import {
  BugBundleSchema,
  BugBundleV11Schema,
  BugBundleV1Schema,
  BUNDLE_SCHEMA_VERSION,
  EXTENSION_VERSION,
} from "@/contracts";

const BASE_SESSION = {
  sessionId: "sess-1",
  tabId: 1,
  origin: "https://example.com",
  state: "ARMED" as const,
  startedAt: 100,
  lastActivityAt: 200,
  nextSeq: 1,
  env: {
    url: "https://example.com/",
    title: "Example",
    userAgent: "Chrome",
    viewport: { width: 1280, height: 800 },
    dpr: 2,
    locale: "en-US",
    timezone: "UTC",
    colorScheme: "light" as const,
    capturedAt: "2026-12-02T00:00:00.000Z",
    iframesCaptured: false as const,
  },
  steps: [],
  networkFailures: [],
  consoleIssues: [],
  health: {
    eventsCaptured: 0,
    eventsDropped: 0,
    hookErrors: 0,
    invalidBridgeMessages: 0,
    injectionFailures: 0,
    quotaEvictions: 0,
    redactionsByClass: {},
    recentErrors: [],
  },
};

describe("bundle contracts (V1 + V1.1)", () => {
  test("BugBundleSchema reads both schemaVersion 1 (passthrough strip) and 1.1 (strict)", () => {
    const v1 = {
      schemaVersion: 1 as const,
      session: BASE_SESSION,
      redaction: { totals: 0, byClass: {} },
      generator: { name: "BugContext AI" as const, version: "1.0.1" },
      futureUnknownField: "ignored-in-v1",
    };
    const parsedV1 = BugBundleSchema.safeParse(v1);
    expect(parsedV1.success).toBe(true);
    expect(BugBundleV1Schema.safeParse(v1).success).toBe(true);

    const v11 = {
      schemaVersion: BUNDLE_SCHEMA_VERSION,
      session: BASE_SESSION,
      redaction: { totals: 0, byClass: {} },
      generator: { name: "BugContext AI" as const, version: EXTENSION_VERSION },
      rejections: [
        {
          fingerprint: "fp-1",
          name: "TypeError",
          nonError: false,
          message: "Cannot read properties of undefined",
          frames: ["at submit (app.ts:10:5)"],
          count: 3,
          firstAt: 100,
          lastAt: 150,
        },
      ],
    };
    expect(BugBundleV11Schema.safeParse(v11).success).toBe(true);
    expect(BugBundleSchema.safeParse(v11).success).toBe(true);
  });

  test("BugBundleV11Schema rejects stray unknown keys (strict on write)", () => {
    const badV11 = {
      schemaVersion: BUNDLE_SCHEMA_VERSION,
      session: BASE_SESSION,
      redaction: { totals: 0, byClass: {} },
      generator: { name: "BugContext AI" as const, version: EXTENSION_VERSION },
      strayKey: true,
    };
    expect(BugBundleV11Schema.safeParse(badV11).success).toBe(false);
    expect(BugBundleSchema.safeParse(badV11).success).toBe(false);
  });
});
