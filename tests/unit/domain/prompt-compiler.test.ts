import { describe, expect, test } from "bun:test";
import { compilePrompt } from "@/domain/prompt-compiler";
import { createEmptySession } from "@/domain/session-reducer";
import type { CaptureSession } from "@/contracts";

function makeRichSession(): CaptureSession {
  const base = createEmptySession({
    sessionId: "sess-1",
    tabId: 1,
    origin: "https://shop.example.com",
    startedAt: 1000,
    env: {
      url: "https://shop.example.com/checkout?token=secret-url-token",
      title: "Checkout",
      userAgent: "Chrome/120",
      viewport: { width: 1280, height: 800 },
      dpr: 2,
      locale: "en-US",
      timezone: "UTC",
      colorScheme: "light",
      capturedAt: "2026-12-02T12:00:00.000Z",
      iframesCaptured: false,
    },
  });

  return {
    ...base,
    steps: Array.from({ length: 20 }, (_, i) => ({
      seq: i + 1,
      at: 1000 + i * 100,
      kind: "click",
      target: {
        primary: `[data-testid="step-${i + 1}"]`,
        fallbacks: [],
        tag: "button",
      },
      repeatCount: 1,
    })),
    networkFailures: Array.from({ length: 5 }, (_, i) => ({
      id: `net-${i}`,
      at: 2000 + i * 100,
      source: "live",
      method: "POST",
      url: `https://shop.example.com/api/pay?api_key=leak${i}`,
      status: 500,
      statusText: "Internal Server Error",
      durationMs: 123,
      kind: "http_error",
      requestHeaderNames: ["content-type"],
      requestBody: `{"password":"raw-secret-${i}","pad":"${"x".repeat(400)}"}`,
      responseBody: `{"error":"boom-${i}","pad":"${"y".repeat(600)}"}`,
      correlation: { "x-request-id": `req-${i}` },
      redactions: 0,
    })),
    consoleIssues: Array.from({ length: 4 }, (_, i) => ({
      fingerprint: `fp-${i}`,
      level: "error",
      message: `Unhandled failure #${i} with token Bearer eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.sig12345`,
      topFrames: ["f1", "f2", "f3", "f4", "f5"],
      count: i + 1,
      firstAt: 1000,
      lastAt: 3000 + i * 100,
      redactions: 0,
    })),
  };
}

describe("promptCompiler", () => {
  test("performs defense-in-depth sink redaction across compiled markdown", () => {
    const doc = compilePrompt(makeRichSession(), { budgetTokens: 4000 });
    expect(doc.markdown).not.toContain("secret-url-token");
    expect(doc.markdown).not.toContain("raw-secret-0");
    expect(doc.markdown).not.toContain("leak0");
    expect(doc.markdown).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(doc.redaction.totals).toBeGreaterThan(0);
    expect(doc.overBudget).toBe(false);
  });

  test("truncates steps before console frames, console issues, and network bodies to fit budget", () => {
    const doc = compilePrompt(makeRichSession(), { budgetTokens: 600 });
    expect(doc.estimatedTokens).toBeLessThanOrEqual(600);
    expect(doc.overBudget).toBe(false);
    expect(doc.truncated.stepsDropped).toBeGreaterThan(0);
    expect(doc.markdown).toContain("## Environment");
    expect(doc.markdown).toContain("Find the root cause");
  });

  test("renders framework context, badge links, and rejection markers without inlining Playwright spec", () => {
    const session = makeRichSession();
    session.consoleIssues.push({
      fingerprint: "rej-1",
      level: "rejection",
      message: "Timeout waiting for payment",
      topFrames: ["at pay (checkout.ts:10:2)"],
      count: 4,
      firstAt: 1000,
      lastAt: 5000,
      redactions: 0,
      rejection: { name: "TimeoutError", nonError: false },
    });

    const doc = compilePrompt(session, {
      budgetTokens: 4000,
      framework: {
        version: 1,
        sessionId: "sess-1",
        probedAt: 2000,
        status: "detected",
        framework: "react",
        frameworkVersion: "19.3.1",
        componentChain: ["PayButton", "CheckoutForm"],
        stateKeys: ["isSubmitting"],
        rootSelector: "#__next",
        nextjs: { router: "app", route: "/checkout", routeIsPattern: false },
        redactions: 0,
      },
      annotations: {
        version: 1,
        base: { width: 1280, height: 800, dpr: 2 },
        ops: [
          { type: "badge", id: "b1", number: 1, at: { x: 10, y: 20 }, linkedStepSeq: 2 },
          { type: "badge", id: "b2", number: 2, at: { x: 30, y: 40 } },
        ],
      },
    });

    expect(doc.markdown).toContain("## Framework Context");
    expect(doc.markdown).toContain("PayButton > CheckoutForm");
    expect(doc.markdown).toContain("Screenshot badge 1 = step #2");
    expect(doc.markdown).toContain("Screenshot badge 2 = unlinked");
    expect(doc.markdown).toContain("[rejection] (×4) TimeoutError: Timeout waiting for payment");
    expect(doc.markdown).not.toContain("@playwright/test");
  });
});
