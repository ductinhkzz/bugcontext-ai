import { describe, expect, test } from "bun:test";
import type { CaptureSession } from "@/contracts";
import { createEmptySession } from "@/domain/session-reducer";
import { deriveStatusStrip, formatTrimSummary } from "@/sidepanel/state/panel-state";

function baseSession(): CaptureSession {
  return createEmptySession({
    sessionId: "sess-1",
    tabId: 1,
    origin: "https://app.test",
    startedAt: 1000,
    env: {
      url: "https://app.test/checkout",
      title: "Checkout",
      userAgent: "Chrome",
      viewport: { width: 1280, height: 800 },
      dpr: 1,
      locale: "en-US",
      timezone: "UTC",
      colorScheme: "light",
      capturedAt: "2026-12-02T00:00:00.000Z",
      iframesCaptured: false,
    },
  });
}

describe("panelState", () => {
  test("derives S0, S1, S2, S3, S4, S5, S8, S10, S11, S12, S13, S14, S15, S16 accurately", () => {
    const emptyBase = {
      session: null,
      restrictedReason: false,
      isArming: false,
      isPicking: false,
      isCapturing: false,
      quotaNoticeDismissed: false,
      transientNotice: null,
      promptDoc: null,
    };

    expect(deriveStatusStrip(emptyBase).stateId).toBe("S0");
    expect(deriveStatusStrip({ ...emptyBase, restrictedReason: true }).stateId).toBe("S12");
    expect(deriveStatusStrip({ ...emptyBase, isArming: true }).stateId).toBe("S1");

    const armedEmpty = baseSession();
    expect(deriveStatusStrip({ ...emptyBase, session: armedEmpty }).stateId).toBe("S2");
    expect(deriveStatusStrip({ ...emptyBase, session: armedEmpty, isPicking: true }).stateId).toBe(
      "S4",
    );
    expect(
      deriveStatusStrip({ ...emptyBase, session: armedEmpty, isCapturing: true }).stateId,
    ).toBe("S5");

    const withStep: CaptureSession = {
      ...armedEmpty,
      steps: [
        {
          seq: 1,
          at: 1001,
          kind: "click",
          target: { primary: "#buy", fallbacks: [], tag: "button" },
          repeatCount: 1,
        },
      ],
    };
    expect(deriveStatusStrip({ ...emptyBase, session: withStep }).stateId).toBe("S3");

    expect(
      deriveStatusStrip({
        ...emptyBase,
        session: { ...withStep, state: "PAUSED_NEEDS_REARM" },
      }).stateId,
    ).toBe("S11");

    expect(
      deriveStatusStrip({
        ...emptyBase,
        session: { ...withStep, state: "STOPPED" },
      }).stateId,
    ).toBe("S16");

    expect(
      deriveStatusStrip({
        ...emptyBase,
        session: { ...withStep, health: { ...withStep.health, quotaEvictions: 1 } },
      }).stateId,
    ).toBe("S14");

    expect(
      deriveStatusStrip({
        ...emptyBase,
        session: { ...withStep, health: { ...withStep.health, hookErrors: 1 } },
      }).stateId,
    ).toBe("S15");

    expect(
      deriveStatusStrip({
        ...emptyBase,
        session: withStep,
        transientNotice: { code: "S8_COPY_REJECTED", message: "Couldn't copy" },
      }).stateId,
    ).toBe("S8");

    expect(
      deriveStatusStrip({
        ...emptyBase,
        session: withStep,
        transientNotice: { code: "S10_EXPORT_FAILED", message: "Export failed" },
      }).stateId,
    ).toBe("S10");

    expect(
      deriveStatusStrip({
        ...emptyBase,
        session: withStep,
        transientNotice: { code: "S13_CAPTURE_GRANT_LOST", message: "Grant lost" },
      }).stateId,
    ).toBe("S13");
  });

  test("formats truncation summary line", () => {
    const line = formatTrimSummary({
      markdown: "",
      estimatedTokens: 1500,
      budgetTokens: 1000,
      overBudget: true,
      truncated: {
        stepsDropped: 4,
        networkDropped: 0,
        networkBodiesTrimmed: 1,
        consoleDropped: 0,
        consoleFramesTrimmed: 2,
      },
      redaction: { totals: 0, byClass: {} },
    });
    expect(line).toBe("Trimmed: 4 oldest steps, 2 console frames, 1 request/response bodies");
  });
});
