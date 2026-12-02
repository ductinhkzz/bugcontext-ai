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
});
