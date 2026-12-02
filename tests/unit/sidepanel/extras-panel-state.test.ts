import { describe, expect, test } from "bun:test";
import type { CaptureSession, FrameworkContext } from "@/contracts";
import { createEmptySession } from "@/domain/session-reducer";
import { formatFrameworkBadgeSummary } from "@/sidepanel/components/framework-badge";
import { deriveStatusStrip } from "@/sidepanel/state/panel-state";

function makeSession(): CaptureSession {
  return createEmptySession({
    sessionId: "sess-m2",
    tabId: 1,
    origin: "https://app.test",
    startedAt: 1000,
    env: {
      url: "https://app.test/checkout",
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
}

describe("M2 sidepanel extras state", () => {
  test("deriveStatusStrip returns S18 when isAnnotating is active", () => {
    const session = makeSession();
    const res = deriveStatusStrip({
      session,
      restrictedReason: false,
      isArming: false,
      isPicking: false,
      isCapturing: false,
      isAnnotating: true,
      quotaNoticeDismissed: false,
      transientNotice: null,
      promptDoc: null,
    });

    expect(res.stateId).toBe("S18");
    expect(res.label).toBe("Annotating · Redact regions burn in on export");
    expect(res.actionKind).toBe("done-annotate");
    expect(res.actionLabel).toBe("Done");
  });

  test("formatFrameworkBadgeSummary formats React/Next/Vue and unknown fallback with keys only", () => {
    const reactCtx: FrameworkContext = {
      version: 1,
      sessionId: "sess-m2",
      probedAt: 1001,
      status: "detected",
      framework: "react",
      frameworkVersion: "19.3.1",
      componentChain: ["CheckoutPage", "OrderForm", "SubmitButton"],
      stateKeys: ["cartItems", "isSubmitting"],
      rootSelector: "#__next",
      nextjs: {
        version: "15.1.0",
        router: "app",
        route: "/checkout",
        routeIsPattern: false,
      },
      redactions: 0,
    };

    const reactSummary = formatFrameworkBadgeSummary(reactCtx);
    expect(reactSummary.headline).toBe("React 19.3.1");
    expect(reactSummary.nextLabel).toBe("Next.js app · /checkout (v15.1.0)");
    expect(reactSummary.chainText).toBe("CheckoutPage > OrderForm > SubmitButton");
    expect(reactSummary.keysText).toBe("cartItems, isSubmitting");

    const unknownCtx: FrameworkContext = {
      version: 1,
      sessionId: "sess-m2",
      probedAt: 1002,
      status: "unknown",
      framework: "unknown",
      componentChain: [],
      stateKeys: [],
      redactions: 0,
    };

    const unknownSummary = formatFrameworkBadgeSummary(unknownCtx);
    expect(unknownSummary.headline).toBe("Framework: unknown");
    expect(unknownSummary.chainText).toBeNull();
    expect(unknownSummary.keysText).toBeNull();
  });
});
