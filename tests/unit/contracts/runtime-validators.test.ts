import { describe, expect, test } from "bun:test";
import {
  BgResponseSchema,
  CaptureSessionSchema,
  ContentToBgMessageSchema,
  ExtensionSettingsSchema,
  PanelToBgMessageSchema,
} from "@/contracts";
import {
  parseBgResponse,
  parseCaptureSession,
  parseContentToBgMessage,
  parseExtensionSettings,
  parsePanelToBgMessage,
} from "@/contracts/runtime-validators";

const VALID_ENV = {
  url: "https://app.example.com/checkout",
  title: "Checkout",
  userAgent: "Chrome/116",
  viewport: { width: 1280, height: 800 },
  dpr: 2,
  locale: "en-US",
  timezone: "UTC",
  colorScheme: "light" as const,
  capturedAt: "2026-12-02T12:00:00.000Z",
  iframesCaptured: false as const,
};

const VALID_ELEMENT = {
  primary: '[data-testid="pay"]',
  fallbacks: ["button.pay"],
  role: "button",
  accessibleName: "Pay now",
  tag: "button",
  rect: { x: 10, y: 20, width: 100, height: 48 },
};

describe("runtimeValidators Zod parity", () => {
  test("ExtensionSettings parity on valid, default-filled, and invalid payloads", () => {
    const validInputs = [
      {},
      {
        schemaVersion: 1,
        theme: "dark",
        stepLimit: 50,
        tokenBudget: 4000,
        maskEmails: false,
        includeScreenshotDefault: false,
        clearAfterExport: true,
        onboardingDismissed: true,
      },
    ];

    for (const input of validInputs) {
      const zodRes = ExtensionSettingsSchema.safeParse(input);
      const rtRes = parseExtensionSettings(input);
      expect(zodRes.success).toBe(true);
      expect(rtRes.ok).toBe(true);
      if (zodRes.success && rtRes.ok) {
        expect(rtRes.data).toEqual(zodRes.data);
      }
    }

    const invalidInputs = [
      null,
      [],
      { schemaVersion: 2 },
      { theme: "sepia" },
      { stepLimit: 5 },
      { stepLimit: 101 },
      { tokenBudget: 400 },
      { tokenBudget: 9000 },
      { maskEmails: "yes" },
    ];

    for (const input of invalidInputs) {
      expect(ExtensionSettingsSchema.safeParse(input).success).toBe(false);
      expect(parseExtensionSettings(input).ok).toBe(false);
    }
  });

  test("CaptureSession parity on valid and invalid payloads", () => {
    const validSession = {
      sessionId: "sess-1",
      tabId: 7,
      origin: "https://app.example.com",
      state: "ARMED",
      startedAt: 1000,
      lastActivityAt: 2000,
      env: VALID_ENV,
      selectedElement: VALID_ELEMENT,
      steps: [
        {
          seq: 1,
          at: 1100,
          kind: "click",
          target: VALID_ELEMENT,
          detail: "Pay",
        },
      ],
      networkFailures: [
        {
          id: "net-1",
          at: 1200,
          source: "live",
          method: "POST",
          url: "https://app.example.com/api/pay",
          status: 500,
          durationMs: 42,
          kind: "http_error",
          correlation: { "x-request-id": "req-1" },
          redactions: 1,
        },
      ],
      consoleIssues: [
        {
          fingerprint: "fp-1",
          level: "error",
          message: "Payment failed",
          topFrames: ["at pay.ts:10"],
          count: 2,
          firstAt: 1200,
          lastAt: 1300,
        },
      ],
      screenshot: {
        pngDataUrl: "data:image/png;base64,QUJD",
        mimeType: "image/png",
        width: 1280,
        height: 800,
        dpr: 2,
        capturedAt: 1400,
        highlight: { rect: { x: 10, y: 20, width: 100, height: 48 }, label: "Pay" },
      },
      health: {
        eventsCaptured: 3,
        redactionsByClass: { secret_field: 1 },
        recentErrors: [
          {
            at: 1500,
            code: "HOOK_RUNTIME_ERROR",
            context: "main-world",
            message: "minor",
            recoverable: true,
          },
        ],
      },
    };

    const zodRes = CaptureSessionSchema.safeParse(validSession);
    const rtRes = parseCaptureSession(validSession);
    expect(zodRes.success).toBe(true);
    expect(rtRes.ok).toBe(true);
    if (zodRes.success && rtRes.ok) {
      expect(rtRes.data).toEqual(zodRes.data);
    }

    const invalidSessions = [
      null,
      { ...validSession, state: "UNKNOWN" },
      { ...validSession, tabId: -1 },
      { ...validSession, env: { ...VALID_ENV, iframesCaptured: true } },
      {
        ...validSession,
        health: { ...validSession.health, redactionsByClass: { bogus_class: 1 } },
      },
      {
        ...validSession,
        screenshot: { ...validSession.screenshot, pngDataUrl: "https://evil.test/x.png" },
      },
    ];

    for (const bad of invalidSessions) {
      expect(CaptureSessionSchema.safeParse(bad).success).toBe(false);
      expect(parseCaptureSession(bad).ok).toBe(false);
    }
  });

  test("ContentToBgMessage parity on valid and invalid payloads", () => {
    const validMsgs = [
      {
        type: "INGEST_BATCH",
        sessionId: "sess-1",
        tabEnv: VALID_ENV,
        steps: [{ at: 100, kind: "click", target: VALID_ELEMENT }],
        networkFailures: [],
        consoleEvents: [{ at: 110, level: "error", message: "Boom", stackFrames: ["at a.ts:1"] }],
      },
      { type: "ELEMENT_PICKED", sessionId: "sess-1", element: VALID_ELEMENT },
      { type: "PICKER_CANCELLED", sessionId: "sess-1" },
    ];

    for (const msg of validMsgs) {
      const zodRes = ContentToBgMessageSchema.safeParse(msg);
      const rtRes = parseContentToBgMessage(msg);
      expect(zodRes.success).toBe(true);
      expect(rtRes).not.toBeNull();
      if (zodRes.success && rtRes) {
        expect(rtRes).toEqual(zodRes.data);
      }
    }

    const invalidMsgs = [
      null,
      { type: "UNKNOWN" },
      { type: "ELEMENT_PICKED", sessionId: "", element: VALID_ELEMENT },
      {
        type: "INGEST_BATCH",
        sessionId: "s",
        steps: Array.from({ length: 101 }, () => ({ at: 1, kind: "click", target: VALID_ELEMENT })),
        networkFailures: [],
        consoleEvents: [],
      },
    ];

    for (const bad of invalidMsgs) {
      expect(ContentToBgMessageSchema.safeParse(bad).success).toBe(false);
      expect(parseContentToBgMessage(bad)).toBeNull();
    }
  });

  test("PanelToBgMessage and BgResponse parity on valid and invalid payloads", () => {
    const validPanelMsgs = [
      { type: "GET_ACTIVE_TAB_STATUS" },
      { type: "START_ELEMENT_PICKER", tabId: 3 },
      { type: "CANCEL_ELEMENT_PICKER", tabId: 3 },
      { type: "CAPTURE_SCREENSHOT", tabId: 3 },
      { type: "STOP_SESSION", tabId: 3 },
      { type: "CLEAR_SESSION", tabId: 3 },
      {
        type: "SAVE_SCREENSHOT",
        tabId: 3,
        screenshot: {
          pngDataUrl: "data:image/webp;base64,QUJD",
          mimeType: "image/webp",
          width: 800,
          height: 600,
          dpr: 1,
          capturedAt: 500,
        },
      },
    ];

    for (const msg of validPanelMsgs) {
      const zodRes = PanelToBgMessageSchema.safeParse(msg);
      const rtRes = parsePanelToBgMessage(msg);
      expect(zodRes.success).toBe(true);
      expect(rtRes).toEqual(zodRes.success ? zodRes.data : null);
    }

    expect(
      PanelToBgMessageSchema.safeParse({ type: "START_ELEMENT_PICKER", tabId: -1 }).success,
    ).toBe(false);
    expect(parsePanelToBgMessage({ type: "START_ELEMENT_PICKER", tabId: -1 })).toBeNull();

    const validResponses = [
      { ok: true, activeTabId: 3, restrictedReason: "RESTRICTED_PAGE" },
      {
        ok: true,
        activeTabId: 3,
        capture: {
          dataUrl: "data:image/png;base64,QUJD",
          viewport: { width: 1280, height: 800 },
          dpr: 2,
          selectedElement: VALID_ELEMENT,
        },
      },
      { ok: false, code: "CAPTURE_GRANT_LOST", message: "Lost grant" },
    ];

    for (const res of validResponses) {
      const zodRes = BgResponseSchema.safeParse(res);
      const rtRes = parseBgResponse(res);
      expect(zodRes.success).toBe(true);
      expect(rtRes).toEqual(zodRes.success ? zodRes.data : null);
    }

    const invalidResponses = [
      { ok: true, restrictedReason: "NOT_A_CODE" },
      { ok: false, code: "NOT_A_CODE", message: "bad" },
      { ok: false, code: "CAPTURE_FAILED", message: "" },
    ];

    for (const bad of invalidResponses) {
      expect(BgResponseSchema.safeParse(bad).success).toBe(false);
      expect(parseBgResponse(bad)).toBeNull();
    }
  });
});
