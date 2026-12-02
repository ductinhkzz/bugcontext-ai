import type { BgResponse, BgToContentMessage, Environment } from "@/contracts";
import { DEFAULT_EXTENSION_SETTINGS, unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError } from "@/contracts/runtime-errors";
import { parseContentToBgMessage, parsePanelToBgMessage } from "@/contracts/runtime-validators";
import type { SessionStorageAdapter, SettingsStorageAdapter } from "@/adapters";
import { createEmptySession } from "@/domain/session-reducer";
import type { CaptureHandler } from "./capture-handler";
import type { FrameworkProbeRunner } from "./framework-probe-runner";
import { injectCaptureScripts, isRestrictedUrl } from "./injector";

export interface RouterTabLike {
  readonly id?: number | undefined;
  readonly url?: string | undefined;
  readonly title?: string | undefined;
  readonly windowId?: number | undefined;
}

export interface RouterTabsApiLike {
  queryActive: () => Promise<RouterTabLike | undefined>;
  sendMessage: (tabId: number, msg: BgToContentMessage) => Promise<unknown>;
}

export interface SessionRouterDeps {
  readonly sessionStorage: SessionStorageAdapter;
  readonly settingsStorage: Pick<SettingsStorageAdapter, "loadSettings">;
  readonly captureHandler: CaptureHandler;
  readonly probeRunner?: FrameworkProbeRunner | undefined;
  readonly injectScripts?: typeof injectCaptureScripts | undefined;
  readonly tabsApi?: RouterTabsApiLike | undefined;
  readonly generateSessionId?: (() => string) | undefined;
  readonly generateChannelToken?: (() => string) | undefined;
  readonly nowFn?: (() => number) | undefined;
}

export interface SessionRouter {
  handleActionClicked: (tab: RouterTabLike) => Promise<void>;
  handleTabUpdated: (
    tabId: number,
    changeInfo: { readonly status?: string | undefined; readonly url?: string | undefined },
    tab: RouterTabLike,
  ) => Promise<void>;
  handleTabActivated: (tabId: number) => Promise<void>;
  handleTabRemoved: (tabId: number) => Promise<void>;
  handleRuntimeMessage: (
    rawMsg: unknown,
    senderTabId?: number,
  ) => Promise<BgResponse | { readonly ok: true } | undefined>;
}

function defaultChannelToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function safeOriginFromUrl(rawUrl?: string): string {
  if (!rawUrl) return "unknown";
  try {
    return new URL(rawUrl).origin;
  } catch {
    return "unknown";
  }
}

function placeholderEnvironment(url?: string, title?: string, nowMs = Date.now()): Environment {
  return {
    url: (url || "about:blank").slice(0, 2048),
    title: (title || "").slice(0, 512),
    userAgent: "Chrome",
    viewport: { width: 1280, height: 800 },
    dpr: 1,
    locale: "en-US",
    timezone: "UTC",
    colorScheme: "no-preference",
    capturedAt: new Date(nowMs).toISOString(),
    iframesCaptured: false,
  };
}

function defaultTabsApi(): RouterTabsApiLike {
  return {
    queryActive: async () => {
      for (const extra of [
        { lastFocusedWindow: true, windowType: "normal" as const },
        { windowType: "normal" as const },
        { currentWindow: true },
      ]) {
        const [tab] = await chrome.tabs.query({ active: true, ...extra });
        if (tab) return tab;
      }
      return undefined;
    },
    sendMessage: (tabId, msg) => chrome.tabs.sendMessage(tabId, msg),
  };
}

function isCrossOriginPermissionError(code: string, message: string): boolean {
  return code === "RESTRICTED_PAGE" || /cannot access|permission|activetab|host/i.test(message);
}

export function createSessionRouter(deps: SessionRouterDeps): SessionRouter {
  const injectFn = deps.injectScripts ?? injectCaptureScripts;
  const tabsApi = deps.tabsApi ?? defaultTabsApi();
  const genSessionId = deps.generateSessionId ?? (() => crypto.randomUUID());
  const genToken = deps.generateChannelToken ?? defaultChannelToken;
  const nowFn = deps.nowFn ?? Date.now;
  const probeRunner = deps.probeRunner;

  const getSettings = async () => {
    const res = await deps.settingsStorage.loadSettings();
    return res.ok ? res.value : DEFAULT_EXTENSION_SETTINGS;
  };

  const closePicker = (tabId: number, reason: "picked" | "cancelled"): Promise<void> =>
    deps.sessionStorage.setPickerState(tabId, { active: false, reason, updatedAt: nowFn() });

  const okTab = (activeTabId: number): BgResponse => ({ ok: true, activeTabId });

  const markRestricted = async (tabId: number, message: string): Promise<void> => {
    await deps.sessionStorage.clearSession(tabId);
    await deps.sessionStorage.setTabError(tabId, {
      code: "RESTRICTED_PAGE",
      message,
      at: nowFn(),
    });
  };

  const injectForTab = async (tabId: number, sessionId: string, url?: string) =>
    injectFn({
      tabId,
      sessionId,
      channelToken: genToken(),
      maskEmails: (await getSettings()).maskEmails,
      url,
    });

  const trySendTab = async (tabId: number, msg: BgToContentMessage): Promise<void> => {
    try {
      await tabsApi.sendMessage(tabId, msg);
    } catch (error) {
      // Content script may already be unloaded or inactive on this tab
      console.debug("bc:tab", error);
    }
  };

  return {
    async handleActionClicked(tab: RouterTabLike): Promise<void> {
      if (tab.id === undefined) return;
      const tabId = tab.id;
      await deps.sessionStorage.setActiveTabId(tabId);

      if (tab.url !== undefined && isRestrictedUrl(tab.url)) {
        await markRestricted(tabId, "Restricted page.");
        return;
      }

      const sessionId = genSessionId();
      const startedAt = nowFn();

      await deps.sessionStorage.setTabError(tabId, null);
      await deps.sessionStorage.setPickerState(tabId, null);
      await deps.sessionStorage.saveSession(
        createEmptySession({
          sessionId,
          tabId,
          origin: safeOriginFromUrl(tab.url),
          startedAt,
          env: placeholderEnvironment(tab.url, tab.title, startedAt),
        }),
      );

      const injectRes = await injectForTab(tabId, sessionId, tab.url);
      if (!injectRes.ok) {
        if (injectRes.error.code === "RESTRICTED_PAGE") {
          await markRestricted(tabId, injectRes.error.message);
          return;
        }
        await deps.sessionStorage.setState(
          tabId,
          "PAUSED_NEEDS_REARM",
          injectRes.error.toDiagnosticsEntry(nowFn()),
        );
      }
    },

    async handleTabUpdated(tabId, changeInfo, tab): Promise<void> {
      if (changeInfo.status !== "loading") return;

      const sessionRes = await deps.sessionStorage.getSession(tabId);
      if (!sessionRes.ok || !sessionRes.value || sessionRes.value.state !== "ARMED") return;

      const session = sessionRes.value;
      const currentUrl = changeInfo.url ?? tab.url;

      const pauseWithDiag = async (
        code: "CROSS_ORIGIN_REVOKED" | "INJECTION_FAILED",
        message: string,
      ) => {
        await deps.sessionStorage.setPickerState(tabId, null);
        await deps.sessionStorage.setState(
          tabId,
          "PAUSED_NEEDS_REARM",
          new BugContextError({ code, context: "background", message }).toDiagnosticsEntry(nowFn()),
        );
      };

      if (currentUrl && isRestrictedUrl(currentUrl)) {
        await pauseWithDiag("CROSS_ORIGIN_REVOKED", "Paused on restricted navigation.");
        return;
      }

      const injectRes = await injectForTab(tabId, session.sessionId, currentUrl);
      if (!injectRes.ok) {
        const isRevoked = isCrossOriginPermissionError(
          injectRes.error.code,
          injectRes.error.message,
        );
        await pauseWithDiag(
          isRevoked ? "CROSS_ORIGIN_REVOKED" : "INJECTION_FAILED",
          isRevoked ? "Paused after cross-origin navigation." : injectRes.error.message,
        );
      }
    },

    handleTabActivated: (tabId: number) => deps.sessionStorage.setActiveTabId(tabId),

    handleTabRemoved: async (tabId: number) => {
      await deps.sessionStorage.clearSession(tabId);
    },

    async handleRuntimeMessage(rawMsg: unknown, senderTabId?: number) {
      const contentMsg = parseContentToBgMessage(rawMsg);
      if (contentMsg) {
        if (senderTabId === undefined) return { ok: true } as const;
        switch (contentMsg.type) {
          case "INGEST_BATCH":
            await deps.sessionStorage.appendBatch(senderTabId, contentMsg, await getSettings());
            return { ok: true } as const;
          case "ELEMENT_PICKED":
          case "PICKER_CANCELLED": {
            const current = await deps.sessionStorage.getSession(senderTabId);
            if (current.ok && current.value && current.value.sessionId === contentMsg.sessionId) {
              const isPicked = contentMsg.type === "ELEMENT_PICKED";
              if (isPicked) {
                await deps.sessionStorage.setSelectedElement(senderTabId, contentMsg.element);
                if (probeRunner && (await getSettings()).includeFrameworkContext) {
                  void probeRunner
                    .runProbeForPick({
                      tabId: senderTabId,
                      sessionId: contentMsg.sessionId,
                      element: contentMsg.element,
                      includeFrameworkContext: true,
                      url: current.value.env.url,
                    })
                    .catch((error) => {
                      console.debug("bc:probe", error);
                    });
                }
              }
              await closePicker(senderTabId, isPicked ? "picked" : "cancelled");
            }
            return { ok: true } as const;
          }
        }
      }

      const panelMsg = parsePanelToBgMessage(rawMsg);
      if (!panelMsg) return undefined;

      switch (panelMsg.type) {
        case "GET_ACTIVE_TAB_STATUS": {
          const activeTab = await tabsApi.queryActive();
          if (!activeTab || activeTab.id === undefined) {
            return { ok: false, code: "NO_ACTIVE_TAB", message: "No active browser tab found." };
          }
          await deps.sessionStorage.setActiveTabId(activeTab.id);
          const tabErr = await deps.sessionStorage.getTabError(activeTab.id);
          const restricted =
            tabErr?.code === "RESTRICTED_PAGE" ||
            (activeTab.url !== undefined && isRestrictedUrl(activeTab.url));
          return {
            ok: true,
            activeTabId: activeTab.id,
            ...(restricted ? { restrictedReason: "RESTRICTED_PAGE" as const } : {}),
          };
        }

        case "START_ELEMENT_PICKER":
          try {
            await tabsApi.sendMessage(panelMsg.tabId, { type: "START_PICKER" });
            await deps.sessionStorage.setPickerState(panelMsg.tabId, {
              active: true,
              reason: "started",
              updatedAt: nowFn(),
            });
            return okTab(panelMsg.tabId);
          } catch (error) {
            await closePicker(panelMsg.tabId, "cancelled");
            return {
              ok: false,
              code: "INJECTION_FAILED",
              message: `Could not start element picker: ${unknownToErrorMessage(error)}`,
            };
          }

        case "CANCEL_ELEMENT_PICKER":
          await trySendTab(panelMsg.tabId, { type: "CANCEL_PICKER" });
          await closePicker(panelMsg.tabId, "cancelled");
          return okTab(panelMsg.tabId);

        case "CAPTURE_SCREENSHOT":
          return deps.captureHandler.captureTabScreenshot(panelMsg.tabId);

        case "SAVE_SCREENSHOT":
          await deps.sessionStorage.saveScreenshot(panelMsg.tabId, panelMsg.screenshot);
          return okTab(panelMsg.tabId);

        case "STOP_SESSION":
          await deps.sessionStorage.setState(panelMsg.tabId, "STOPPED");
          await deps.sessionStorage.setPickerState(panelMsg.tabId, null);
          await trySendTab(panelMsg.tabId, { type: "STOP_CAPTURE" });
          return okTab(panelMsg.tabId);

        case "CLEAR_SESSION":
          await deps.sessionStorage.clearSession(panelMsg.tabId);
          return okTab(panelMsg.tabId);
      }
    },
  };
}
