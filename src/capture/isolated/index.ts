import type { ContentToBgMessage, ElementRef, Environment } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { redactString, redactUrl } from "@/domain/redact";
import { createBatchSender, type BatchSender } from "./batch-sender";
import { createBridgeReceiver } from "./bridge-receiver";
import { parseBgToContentMessage } from "./bridge-schema";
import { createDomRecorder, type DomRecorderController } from "./dom-recorder";
import { createElementPicker, type ElementPickerController } from "./element-picker";

const ISOLATED_ARM_SYMBOL = Symbol.for("bugcontext.armIsolated");
const ISOLATED_STATE_SYMBOL = Symbol.for("bugcontext.isolatedState");

type ArmIsolatedFn = (sessionId: string, channelToken: string, maskEmails?: boolean) => void;

interface ActiveIsolatedRuntime {
  sessionId: string;
  maskEmails: boolean;
  teardown: () => void;
  picker: ElementPickerController;
  batchSender: BatchSender;
}

type GlobalWithIsolated = typeof globalThis & {
  [ISOLATED_ARM_SYMBOL]?: ArmIsolatedFn;
  [ISOLATED_STATE_SYMBOL]?: ActiveIsolatedRuntime;
};

function readHostEnvironment(maskEmails: boolean): Environment {
  const safeUrl = redactUrl(window.location.href, { maskEmails }).url.slice(0, 2048);
  const safeTitle = redactString(document.title || "", { maskEmails }).text.slice(0, 512);
  const colorScheme = window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : window.matchMedia?.("(prefers-color-scheme: light)").matches
      ? "light"
      : "no-preference";

  let timezone = "UTC";
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    timezone = "UTC";
  }

  return {
    url: safeUrl || "about:blank",
    title: safeTitle,
    userAgent: (navigator.userAgent || "Chrome").slice(0, 512),
    viewport: {
      width: Math.max(1, Math.round(window.innerWidth || 1)),
      height: Math.max(1, Math.round(window.innerHeight || 1)),
    },
    dpr: Math.max(0.5, window.devicePixelRatio || 1),
    locale: (navigator.language || "en-US").slice(0, 32),
    timezone: timezone.slice(0, 64),
    colorScheme,
    capturedAt: new Date().toISOString(),
    iframesCaptured: false,
  };
}

function sendToBackground(msg: ContentToBgMessage): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

function createRuntime(
  sessionId: string,
  channelToken: string,
  maskEmails: boolean,
): ActiveIsolatedRuntime {
  const batchSender = createBatchSender({
    sessionId,
    getEnvironment: () => readHostEnvironment(maskEmails),
    sendMessage: sendToBackground,
  });

  const picker = createElementPicker({
    maskEmails,
    onPicked: (element: ElementRef) => {
      void sendToBackground({
        type: "ELEMENT_PICKED",
        sessionId,
        element,
      }).catch((err) => {
        console.warn("[BugContext] ELEMENT_PICKED delivery failed:", unknownToErrorMessage(err));
      });
    },
    onCancelled: () => {
      void sendToBackground({
        type: "PICKER_CANCELLED",
        sessionId,
      }).catch((err) => {
        console.warn("[BugContext] PICKER_CANCELLED delivery failed:", unknownToErrorMessage(err));
      });
    },
  });

  const domRecorder: DomRecorderController = createDomRecorder({
    maskEmails,
    isPickerActive: () => picker.isActive(),
    onStep: (step) => {
      batchSender.enqueueStep(step);
    },
  });

  const bridgeReceiver = createBridgeReceiver({
    expectedWindow: window,
    sessionId,
    channelToken,
    onPayload: (payload) => {
      switch (payload.type) {
        case "NETWORK_FAILURE": {
          batchSender.enqueueNetworkFailure(payload.event, payload.redactionsByClass);
          break;
        }
        case "CONSOLE_EVENT": {
          batchSender.enqueueConsoleEvent(payload.event);
          break;
        }
        case "NAV_EVENT": {
          batchSender.enqueueStep({
            at: payload.event.at,
            kind: "navigate",
            target: {
              primary: payload.event.url.slice(0, 300),
              fallbacks: [],
              tag: "document",
            },
            detail: payload.event.trigger,
            repeatCount: 1,
          });
          break;
        }
        case "HOOK_ERROR": {
          batchSender.incrementHookError();
          break;
        }
      }
    },
    onInvalid: () => {
      batchSender.incrementInvalidBridgeMessage();
    },
  });

  const onWindowMessage = (event: MessageEvent): void => {
    bridgeReceiver.handleMessage({ source: event.source, data: event.data });
  };

  window.addEventListener("message", onWindowMessage);
  domRecorder.install();

  const onRuntimeMessage = (
    rawMsg: unknown,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ): boolean | void => {
    const parsed = parseBgToContentMessage(rawMsg);
    if (!parsed) {
      return;
    }

    switch (parsed.type) {
      case "START_PICKER": {
        picker.start();
        sendResponse({ ok: true });
        return;
      }
      case "CANCEL_PICKER": {
        picker.cancel();
        sendResponse({ ok: true });
        return;
      }
      case "HIDE_OVERLAY_FOR_CAPTURE": {
        void picker.hideForCapture().then(() => {
          sendResponse({ ok: true });
        });
        return true;
      }
      case "RESTORE_OVERLAY_AFTER_CAPTURE": {
        picker.restoreAfterCapture();
        sendResponse({ ok: true });
        return;
      }
      case "STOP_CAPTURE": {
        teardown();
        sendResponse({ ok: true });
        return;
      }
    }
  };

  chrome.runtime.onMessage.addListener(onRuntimeMessage);

  const teardown = (): void => {
    window.removeEventListener("message", onWindowMessage);
    chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    picker.cancel();
    domRecorder.destroy();
    void batchSender.flush().finally(() => {
      batchSender.destroy();
    });
  };

  return {
    sessionId,
    maskEmails,
    teardown,
    picker,
    batchSender,
  };
}

const g = globalThis as GlobalWithIsolated;

g[ISOLATED_ARM_SYMBOL] = (sessionId: string, channelToken: string, maskEmails = true): void => {
  const existing = g[ISOLATED_STATE_SYMBOL];
  if (existing) {
    existing.teardown();
  }
  g[ISOLATED_STATE_SYMBOL] = createRuntime(sessionId, channelToken, maskEmails);
};
