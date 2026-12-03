import { describe, expect, test } from "bun:test";
import type { CaptureSession } from "@/contracts";
import { createEmptySession } from "@/domain/session-reducer";
import {
  deriveHeaderPill,
  deriveStatusStrip,
  formatTrimSummary,
  isContextualAlertState,
  type PanelStatusId,
} from "@/sidepanel/state/panel-state";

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

  test("derives S19 when annotatorDegraded is true", () => {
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

    const withSession = deriveStatusStrip({
      ...emptyBase,
      session: baseSession(),
      annotatorDegraded: true,
    });
    expect(withSession).toEqual({
      stateId: "S19",
      label: "Annotator unavailable — screenshot and prompt unaffected",
      severity: "warn",
    });

    const withoutSession = deriveStatusStrip({
      ...emptyBase,
      annotatorDegraded: true,
    });
    expect(withoutSession.stateId).toBe("S19");
    expect(withoutSession.severity).toBe("warn");

    // Active annotator session takes precedence over degraded flag
    expect(
      deriveStatusStrip({
        ...emptyBase,
        session: baseSession(),
        isAnnotating: true,
        annotatorDegraded: true,
      }).stateId,
    ).toBe("S18");
  });

  test("classifies contextual alert states accurately across S0..S19", () => {
    const contextualIds: readonly PanelStatusId[] = [
      "S8",
      "S10",
      "S11",
      "S12",
      "S13",
      "S14",
      "S15",
      "S18",
      "S19",
    ];
    const nominalIds: readonly PanelStatusId[] = [
      "S0",
      "S1",
      "S2",
      "S3",
      "S4",
      "S5",
      "S6",
      "S16",
      "S17",
    ];

    for (const id of contextualIds) {
      expect(isContextualAlertState(id)).toBe(true);
    }
    for (const id of nominalIds) {
      expect(isContextualAlertState(id)).toBe(false);
    }
  });

  test("derives HeaderPillPresentation across idle, arming, recording, picking, paused, stopped, and restricted", () => {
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

    expect(deriveHeaderPill(emptyBase)).toEqual({
      tone: "neutral",
      prefix: "Not recording",
      pulseDot: false,
    });

    expect(deriveHeaderPill({ ...emptyBase, restrictedReason: true })).toEqual({
      tone: "warn",
      prefix: "Restricted",
      pulseDot: false,
    });

    expect(deriveHeaderPill({ ...emptyBase, isArming: true })).toEqual({
      tone: "active",
      prefix: "Starting…",
      pulseDot: false,
    });

    const armed = baseSession();
    expect(deriveHeaderPill({ ...emptyBase, session: armed })).toEqual({
      tone: "recording",
      prefix: "Recording",
      hostMono: "app.test",
      pulseDot: true,
      headerActionKind: "stop",
      headerActionLabel: "Stop",
    });

    expect(deriveHeaderPill({ ...emptyBase, session: armed, isCapturing: true })).toEqual({
      tone: "active",
      prefix: "Capturing…",
      hostMono: "app.test",
      pulseDot: false,
    });

    expect(deriveHeaderPill({ ...emptyBase, session: armed, isPicking: true })).toEqual({
      tone: "active",
      prefix: "Picking…",
      hostMono: "app.test",
      pulseDot: false,
      headerActionKind: "cancel-pick",
      headerActionLabel: "Cancel pick",
    });

    expect(
      deriveHeaderPill({
        ...emptyBase,
        session: { ...armed, state: "PAUSED_NEEDS_REARM" },
      }),
    ).toEqual({
      tone: "paused",
      prefix: "Paused",
      hostMono: "app.test",
      pulseDot: false,
    });

    expect(
      deriveHeaderPill({
        ...emptyBase,
        session: { ...armed, state: "STOPPED" },
      }),
    ).toEqual({
      tone: "neutral",
      prefix: "Stopped",
      hostMono: "app.test",
      pulseDot: false,
      headerActionKind: "clear",
      headerActionLabel: "Clear",
    });

    // Contextual alert states (S8, S14, S18, S19) keep recording pill intact in R1 header
    expect(
      deriveHeaderPill({
        ...emptyBase,
        session: armed,
        annotatorDegraded: true,
        transientNotice: { code: "S8_COPY_REJECTED", message: "Couldn't copy" },
      }),
    ).toEqual({
      tone: "recording",
      prefix: "Recording",
      hostMono: "app.test",
      pulseDot: true,
      headerActionKind: "stop",
      headerActionLabel: "Stop",
    });
  });
});
