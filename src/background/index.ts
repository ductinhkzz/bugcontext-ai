import { loadExtensionSettings } from "@/adapters/storage-local";
import { createSessionStorageAdapter } from "@/adapters/storage-session";
import { pendingCaptureStorageKey } from "@/adapters/storage-session-reader";
import { createCaptureHandler } from "./capture-handler";
import { createFrameworkProbeRunner } from "./framework-probe-runner";
import { createSessionRouter } from "./session-router";

const sessionStorage = createSessionStorageAdapter();
const captureHandler = createCaptureHandler({ sessionStorage });
const probeRunner = createFrameworkProbeRunner({
  onDiagnostic: async (tabId, entry) => {
    await sessionStorage.appendDiagnostic(tabId, entry);
  },
});
const router = createSessionRouter({
  sessionStorage,
  settingsStorage: { loadSettings: () => loadExtensionSettings() },
  captureHandler,
  probeRunner,
});

chrome.action.onClicked.addListener((tab) => {
  // Must open Side Panel synchronously before any await to preserve activeTab/user gesture
  if (tab.id !== undefined) {
    void chrome.sidePanel.open({ tabId: tab.id }).catch((e) => console.debug("bc:panel", e));
  }
  void router.handleActionClicked(tab);
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== "capture-screenshot") {
    return;
  }
  const handleCaptureCommand = async (): Promise<void> => {
    let targetTabId = tab?.id;
    if (targetTabId === undefined) {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      targetTabId = active?.id;
    }
    if (targetTabId === undefined) {
      return;
    }
    const rawRes = await captureHandler.captureTabScreenshot(targetTabId);
    if (!rawRes.ok || !rawRes.capture) {
      await sessionStorage.setTabError(targetTabId, {
        code: rawRes.ok ? "CAPTURE_FAILED" : rawRes.code,
        message: rawRes.ok ? "No image captured." : rawRes.message,
        at: Date.now(),
      });
      return;
    }
    await sessionStorage.setTabError(targetTabId, null);
    await sessionStorage.saveScreenshot(targetTabId, {
      pngDataUrl: rawRes.capture.dataUrl,
      mimeType: "image/png",
      width: Math.max(1, Math.round(rawRes.capture.viewport.width)),
      height: Math.max(1, Math.round(rawRes.capture.viewport.height)),
      dpr: rawRes.capture.dpr,
      capturedAt: Date.now(),
    });
    // Side Panel annotates with OffscreenCanvas highlight when open/opened
    await chrome.storage.session.set({
      [pendingCaptureStorageKey(targetTabId)]: rawRes.capture,
    });
  };
  void handleCaptureCommand().catch((e) => console.debug("bc:cmd", e));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  void router.handleTabUpdated(tabId, changeInfo, tab);
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  void router.handleTabActivated(activeInfo.tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void router.handleTabRemoved(tabId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  void router
    .handleRuntimeMessage(message, sender.tab?.id)
    .then((res) => {
      sendResponse(res ?? { ok: true });
    })
    .catch((err) => {
      sendResponse({
        ok: false,
        code: "CAPTURE_FAILED",
        message: err instanceof Error ? err.message : "Background error",
      });
    });
  return true;
});
