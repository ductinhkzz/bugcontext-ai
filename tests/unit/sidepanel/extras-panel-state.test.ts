import { describe, expect, test } from "bun:test";
import type { CaptureSession, FrameworkContext } from "@/contracts";
import { createEmptySession } from "@/domain/session-reducer";
import { formatFrameworkBadgeSummary } from "@/sidepanel/components/framework-badge";
import { PanelHeader } from "@/sidepanel/components/panel-header";
import { StatusStrip } from "@/sidepanel/components/status-strip";
import {
  deriveHeaderPill,
  deriveStatusStrip,
  isContextualAlertState,
  type PanelDerivationInput,
} from "@/sidepanel/state/panel-state";

function isElementLike(
  node: unknown,
): node is { readonly type: unknown; readonly props: Record<string, unknown> } {
  return typeof node === "object" && node !== null && "props" in node && "type" in node;
}

function collectTestIdElements(
  node: unknown,
  testId: string,
  out: Array<Record<string, unknown>> = [],
): Array<Record<string, unknown>> {
  if (Array.isArray(node)) {
    for (const child of node) collectTestIdElements(child, testId, out);
    return out;
  }
  if (!isElementLike(node)) return out;
  if (node.props["data-testid"] === testId) {
    out.push(node.props);
  }
  if ("children" in node.props && node.props.children !== undefined) {
    collectTestIdElements(node.props.children, testId, out);
  }
  return out;
}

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

  test("deriveStatusStrip returns S19 when annotatorDegraded is true", () => {
    const session = makeSession();
    const input: PanelDerivationInput = {
      session,
      restrictedReason: false,
      isArming: false,
      isPicking: false,
      isCapturing: false,
      isAnnotating: false,
      annotatorDegraded: true,
      quotaNoticeDismissed: false,
      transientNotice: null,
      promptDoc: null,
    };

    const status = deriveStatusStrip(input);
    expect(status.stateId).toBe("S19");
    expect(status.severity).toBe("warn");
    expect(status.label).toBe("Annotator unavailable — screenshot and prompt unaffected");
    expect(isContextualAlertState(status.stateId)).toBe(true);

    const pill = deriveHeaderPill(input);
    expect(pill.tone).toBe("recording");
  });

  test("PanelHeader and StatusStrip maintain exact single-instance data-testid='status-strip' across nominal and contextual states", () => {
    const session = makeSession();
    const baseInput: PanelDerivationInput = {
      session,
      restrictedReason: false,
      isArming: false,
      isPicking: false,
      isCapturing: false,
      isAnnotating: false,
      annotatorDegraded: false,
      quotaNoticeDismissed: false,
      transientNotice: null,
      promptDoc: null,
    };

    const inspectCombined = (input: PanelDerivationInput) => {
      const status = deriveStatusStrip(input);
      const pill = deriveHeaderPill(input);
      const isContextualAlert = isContextualAlertState(status.stateId);
      const ref = { current: null };

      const headerTree = PanelHeader({
        status,
        pill,
        isContextualAlert,
        onHeaderAction: () => undefined,
        onOpenSettings: () => undefined,
        onOpenShortcuts: () => undefined,
        settingsTriggerRef: ref,
        shortcutsTriggerRef: ref,
      });
      const stripTree = StatusStrip({
        status,
        onAction: () => undefined,
      });

      const headerStrips = collectTestIdElements(headerTree, "status-strip");
      const stripStrips = collectTestIdElements(stripTree, "status-strip");
      return {
        headerStrips,
        stripStrips,
        stripTree,
        total: headerStrips.length + stripStrips.length,
      };
    };

    const nominal = inspectCombined(baseInput);
    expect(nominal.total).toBe(1);
    expect(nominal.headerStrips.length).toBe(1);
    expect(nominal.headerStrips[0]?.["data-state-id"]).toBe("S2");
    expect(nominal.stripTree).toBeNull();

    const s18 = inspectCombined({ ...baseInput, isAnnotating: true });
    expect(s18.total).toBe(1);
    expect(s18.headerStrips.length).toBe(0);
    expect(s18.stripStrips.length).toBe(1);
    expect(s18.stripStrips[0]?.["data-state-id"]).toBe("S18");

    const s19 = inspectCombined({ ...baseInput, annotatorDegraded: true });
    expect(s19.total).toBe(1);
    expect(s19.headerStrips.length).toBe(0);
    expect(s19.stripStrips.length).toBe(1);
    expect(s19.stripStrips[0]?.["data-state-id"]).toBe("S19");
  });
});
