import type { BgResponse, BgToContentMessage, RawCaptureResult } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import type { SessionStorageAdapter } from "@/adapters";

export interface CaptureTabsApiLike {
  get: (tabId: number) => Promise<{ id?: number | undefined; windowId: number }>;
  sendMessage: (tabId: number, msg: BgToContentMessage) => Promise<unknown>;
  captureVisibleTab: (windowId: number, options: { format: "png" }) => Promise<string>;
}

export interface CaptureHandlerDeps {
  readonly sessionStorage: SessionStorageAdapter;
  readonly tabsApi?: CaptureTabsApiLike | undefined;
}

export interface CaptureHandler {
  captureTabScreenshot: (tabId: number) => Promise<BgResponse>;
}

function defaultTabsApi(): CaptureTabsApiLike {
  return {
    get: (tabId) => chrome.tabs.get(tabId),
    sendMessage: (tabId, msg) => chrome.tabs.sendMessage(tabId, msg),
    captureVisibleTab: (windowId, opts) => chrome.tabs.captureVisibleTab(windowId, opts),
  };
}

export function createCaptureHandler(deps: CaptureHandlerDeps): CaptureHandler {
  const tabsApi = deps.tabsApi ?? defaultTabsApi();

  const tryOverlayMsg = async (
    tabId: number,
    type: "HIDE_OVERLAY_FOR_CAPTURE" | "RESTORE_OVERLAY_AFTER_CAPTURE",
  ): Promise<boolean> => {
    try {
      await tabsApi.sendMessage(tabId, { type });
      return true;
    } catch (error) {
      // Content script or picker may not be active; safe to proceed
      console.debug(`[BugContext] ${type} skipped:`, unknownToErrorMessage(error));
      return false;
    }
  };

  return {
    async captureTabScreenshot(tabId: number): Promise<BgResponse> {
      let hidOverlay = false;
      try {
        const tab = await tabsApi.get(tabId);
        hidOverlay = await tryOverlayMsg(tabId, "HIDE_OVERLAY_FOR_CAPTURE");

        const dataUrl = await tabsApi.captureVisibleTab(tab.windowId, { format: "png" });
        const sessionRes = await deps.sessionStorage.getSession(tabId);
        const session = sessionRes.ok ? sessionRes.value : null;

        const capture: RawCaptureResult = {
          dataUrl,
          viewport: session?.env.viewport ?? { width: 1280, height: 800 },
          dpr: session?.env.dpr ?? 1,
          ...(session?.selectedElement ? { selectedElement: session.selectedElement } : {}),
        };

        return {
          ok: true,
          activeTabId: tabId,
          capture,
        };
      } catch (error) {
        return {
          ok: false,
          code: "CAPTURE_GRANT_LOST",
          message: `Screenshot unavailable: ${unknownToErrorMessage(error)}`,
        };
      } finally {
        if (hidOverlay) {
          await tryOverlayMsg(tabId, "RESTORE_OVERLAY_AFTER_CAPTURE");
        }
      }
    },
  };
}
