import { describe, expect, test } from "bun:test";
import { BugBundleSchema, BUNDLE_SCHEMA_VERSION, EXTENSION_VERSION } from "@/contracts";
import { buildBugBundle, formatZipFilename } from "@/domain/bundle-builder";
import { createEmptySession } from "@/domain/session-reducer";

describe("bundleBuilder", () => {
  test("produces schemaVersion 1.1 BugBundle valid against BugBundleSchema", () => {
    const session = createEmptySession({
      sessionId: "sess-1",
      tabId: 7,
      origin: "https://example.com",
      startedAt: 1000,
      env: {
        url: "https://example.com/",
        title: "Example",
        userAgent: "Chrome",
        viewport: { width: 1024, height: 768 },
        dpr: 1,
        locale: "en-US",
        timezone: "UTC",
        colorScheme: "dark",
        capturedAt: "2026-12-02T00:00:00.000Z",
        iframesCaptured: false,
      },
    });
    session.health.redactionsByClass = { jwt: 2, cookie: 1 };
    session.screenshot = {
      pngDataUrl: "data:image/png;base64,QUJD",
      mimeType: "image/png",
      width: 1024,
      height: 768,
      dpr: 1,
      capturedAt: 1001,
    };

    const bundle = buildBugBundle(session);
    const parsed = BugBundleSchema.safeParse(bundle);
    expect(parsed.success).toBe(true);
    expect(bundle.schemaVersion).toBe(BUNDLE_SCHEMA_VERSION);
    expect(bundle.generator.version).toBe(EXTENSION_VERSION);
    expect(bundle.redaction.totals).toBe(3);
    expect(bundle.session.screenshot).toBeDefined();

    const omitted = buildBugBundle(session, { omitScreenshot: true });
    expect(omitted.session.screenshot).toBeUndefined();
    expect(BugBundleSchema.safeParse(omitted).success).toBe(true);
  });

  test("formats deterministic zip filename", () => {
    const ts = Date.UTC(2026, 11, 2, 14, 5, 9);
    const name = formatZipFilename(ts);
    expect(name).toMatch(/^bugcontext-\d{8}-\d{6}\.zip$/);
  });
});
