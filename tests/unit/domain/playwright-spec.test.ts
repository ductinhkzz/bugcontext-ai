import { describe, expect, test } from "bun:test";
import { BUNDLE_SCHEMA_VERSION, EXTENSION_VERSION, type BugBundleV11 } from "@/contracts";
import { toPlaywrightSpec } from "@/domain/playwright-spec";
import { createEmptySession } from "@/domain/session-reducer";

function makeBundle(): BugBundleV11 {
  const session = createEmptySession({
    sessionId: "pw-1",
    tabId: 1,
    origin: "https://app.example.com",
    startedAt: 100,
    env: {
      url: "https://app.example.com/checkout?token=secret123",
      title: "Checkout",
      userAgent: "Chrome",
      viewport: { width: 1280, height: 800 },
      dpr: 2,
      locale: "en-US",
      timezone: "UTC",
      colorScheme: "light",
      capturedAt: "2026-12-02T00:00:00.000Z",
      iframesCaptured: false,
    },
  });
  session.steps = [
    {
      seq: 1,
      at: 110,
      kind: "input",
      repeatCount: 1,
      target: { primary: '[data-testid="password-input"]', fallbacks: [], tag: "input" },
    },
    {
      seq: 2,
      at: 120,
      kind: "input",
      repeatCount: 1,
      target: { primary: '[aria-label="Email"]', fallbacks: [], tag: "input" },
    },
    {
      seq: 3,
      at: 130,
      kind: "click",
      repeatCount: 1,
      target: {
        primary: '[aria-label="Pay now"][role="button"]',
        fallbacks: [],
        role: "button",
        accessibleName: "Pay now",
        tag: "button",
      },
    },
  ];
  session.networkFailures = [
    {
      id: "n1",
      at: 140,
      source: "live",
      method: "POST",
      url: "https://app.example.com/api/pay?key=secret",
      status: 500,
      durationMs: 42,
      kind: "http_error",
      requestHeaderNames: ["authorization"],
      correlation: {},
      redactions: 1,
    },
  ];

  return {
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    session,
    redaction: { totals: 1, byClass: { secret_field: 1 } },
    generator: { name: "BugContext AI", version: EXTENSION_VERSION },
  };
}

describe("playwrightSpec generator", () => {
  test("generates locator-ranked repro spec with query stripped and placeholder fills", () => {
    const res = toPlaywrightSpec(makeBundle());
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value).toContain('import { test, expect } from "@playwright/test";');
    expect(res.value).toContain('await page.goto("https://app.example.com/checkout");');
    expect(res.value).not.toContain("secret123");
    expect(res.value).toContain('await page.getByTestId("password-input").fill("<redacted>");');
    expect(res.value).toContain('await page.getByLabel("Email").fill("<value>");');
    expect(res.value).toContain('await page.getByRole("button", { name: "Pay now" }).click();');
    expect(res.value).toContain("// Observed: POST https://app.example.com/api/pay -> 500");
    expect(res.value).toContain('page.on("pageerror"');
  });

  test("returns SPEC_GENERATION_FAILED when there are zero steps", () => {
    const empty = makeBundle();
    empty.session.steps = [];
    const res = toPlaywrightSpec(empty);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("SPEC_GENERATION_FAILED");
    }
  });
});
