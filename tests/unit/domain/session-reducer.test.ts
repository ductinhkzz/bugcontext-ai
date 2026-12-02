import { describe, expect, test } from "bun:test";
import { DEFAULT_EXTENSION_SETTINGS } from "@/contracts";
import {
  applyEventBatch,
  createEmptySession,
  enforceSessionCaps,
  selectLruEvictionTarget,
} from "@/domain/session-reducer";

function makeSession(tabId: number, lastActivityAt: number) {
  const session = createEmptySession({
    sessionId: `sess-${tabId}`,
    tabId,
    origin: "https://example.com",
    startedAt: 1000,
    env: {
      url: "https://example.com/",
      title: "Example",
      userAgent: "Chrome",
      viewport: { width: 1280, height: 720 },
      dpr: 1,
      locale: "en-US",
      timezone: "UTC",
      colorScheme: "light",
      capturedAt: "2026-12-02T00:00:00.000Z",
      iframesCaptured: false,
    },
  });
  return { ...session, lastActivityAt };
}

describe("sessionReducer", () => {
  test("enforces 500-event cap and increments quotaEvictions", () => {
    let session = makeSession(1, 1000);
    const steps = Array.from({ length: 520 }, (_, i) => ({
      at: 1000 + i,
      kind: "click" as const,
      target: { primary: `[data-testid="btn-${i}"]`, fallbacks: [], tag: "button" },
      repeatCount: 1,
    }));

    session = applyEventBatch(
      session,
      {
        type: "INGEST_BATCH",
        sessionId: session.sessionId,
        steps,
        networkFailures: [],
        consoleEvents: [],
        hookErrors: 0,
        invalidBridgeMessages: 0,
        redactionsByClass: {},
      },
      { ...DEFAULT_EXTENSION_SETTINGS, stepLimit: 100 },
    );

    const capped = enforceSessionCaps({
      ...session,
      steps: Array.from({ length: 520 }, (_, i) => ({
        seq: i + 1,
        at: 1000 + i,
        kind: "click" as const,
        target: { primary: `[data-testid="btn-${i}"]`, fallbacks: [], tag: "button" },
        repeatCount: 1,
      })),
    });

    const totalItems =
      capped.steps.length + capped.networkFailures.length + capped.consoleIssues.length;
    expect(totalItems).toBeLessThanOrEqual(500);
    expect(capped.health.quotaEvictions).toBeGreaterThan(0);
  });

  test("selects oldest inactive tab before active tab for LRU eviction", () => {
    const s1 = makeSession(1, 500); // active, oldest
    const s2 = makeSession(2, 900); // inactive, older
    const s3 = makeSession(3, 1200); // inactive, newer

    const victim = selectLruEvictionTarget([s1, s2, s3], 1);
    expect(victim?.tabId).toBe(2);
    expect(selectLruEvictionTarget([s1], 1)).toBeUndefined();
  });
});
