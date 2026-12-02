import type { BgResponse, BgToContentMessage, CaptureSession, Environment } from "@/contracts";
import { DEFAULT_EXTENSION_SETTINGS, unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError } from "@/contracts/runtime-errors";
import { parseContentToBgMessage, parsePanelToBgMessage } from "@/contracts/runtime-validators";
import type { SessionStorageAdapter, SettingsStorageAdapter } from "@/adapters";
import { createEmptySession } from "@/domain/session-reducer";
import type { CaptureHandler } from "./capture-handler";
import { injectCaptureScripts, isRestrictedUrl, type InjectCaptureParams } from "./injector";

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
  readonly settingsStorage: SettingsStorageAdapter;
  readonly captureHandler: CaptureHandler;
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
      const [focusedNormal] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
        windowType: "normal",
      });
      if (focusedNormal) return focusedNormal;
      const normalTabs = await chrome.tabs.query({ active: true, windowType: "normal" });
      if (normalTabs[0]) return normalTabs[0];
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      return tabs[0];
    },
    sendMessage: (tabId, msg) => chrome.tabs.sendMessage(tabId, msg),
  };
}

function isCrossOriginPermissionError(code: string, message: string): boolean {
  if (code === "RESTRICTED_PAGE") return true;
  const lower = message.toLowerCase();
  return (
    lower.includes("cannot access") ||
    lower.includes("permission") ||
    lower.includes("activetab") ||
    lower.includes("host")
  );
}

export function createSessionRouter(deps: SessionRouterDeps): SessionRouter {
  const injectFn = deps.injectScripts ?? injectCaptureScripts;
  const tabsApi = deps.tabsApi ?? defaultTabsApi();
  const genSessionId = deps.generateSessionId ?? (() => crypto.randomUUID());
  const genToken = deps.generateChannelToken ?? defaultChannelToken;
  const nowFn = deps.nowFn ?? Date.now;

  const getMaskEmails = async (): Promise<boolean> => {
    const res = await deps.settingsStorage.loadSettings();
    return res.ok ? res.value.maskEmails : DEFAULT_EXTENSION_SETTINGS.maskEmails;
  };

  const getSettings = async () => {
    const res = await deps.settingsStorage.loadSettings();
    return res.ok ? res.value : DEFAULT_EXTENSION_SETTINGS;
  };

  const closePicker = (tabId: number, reason: "picked" | "cancelled"): Promise<void> =>
    deps.sessionStorage.setPickerState(tabId, { active: false, reason, updatedAt: nowFn() });

  return {
    async handleActionClicked(tab: RouterTabLike): Promise<void> {
      if (tab.id === undefined) return;
      const tabId = tab.id;
      await deps.sessionStorage.setActiveTabId(tabId);

      if (tab.url !== undefined && isRestrictedUrl(tab.url)) {
        await deps.sessionStorage.clearSession(tabId);
        await deps.sessionStorage.setTabError(tabId, {
          code: "RESTRICTED_PAGE",
          message: "Chrome blocks extensions on this page.",
          at: nowFn(),
        });
        return;
      }

      const sessionId = genSessionId();
      const channelToken = genToken();
      const maskEmails = await getMaskEmails();
      const startedAt = nowFn();

      const newSession: CaptureSession = createEmptySession({
        sessionId,
        tabId,
        origin: safeOriginFromUrl(tab.url),
        startedAt,
        env: placeholderEnvironment(tab.url, tab.title, startedAt),
      });

      await deps.sessionStorage.setTabError(tabId, null);
      await deps.sessionStorage.setPickerState(tabId, null);
      await deps.sessionStorage.saveSession(newSession);

      const injectParams: InjectCaptureParams = {
        tabId,
        sessionId,
        channelToken,
        maskEmails,
        url: tab.url,
      };
      const injectRes = await injectFn(injectParams);
      if (!injectRes.ok) {
        if (injectRes.error.code === "RESTRICTED_PAGE") {
          await deps.sessionStorage.clearSession(tabId);
          await deps.sessionStorage.setTabError(tabId, {
            code: "RESTRICTED_PAGE",
            message: injectRes.error.message,
            at: nowFn(),
          });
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
      if (changeInfo.status !== "loading") {
        return;
      }

      const sessionRes = await deps.sessionStorage.getSession(tabId);
      if (!sessionRes.ok || !sessionRes.value || sessionRes.value.state !== "ARMED") {
        return;
      }

      const session = sessionRes.value;
      const currentUrl = changeInfo.url ?? tab.url;

      if (currentUrl && isRestrictedUrl(currentUrl)) {
        const diag = new BugContextError({
          code: "CROSS_ORIGIN_REVOKED",
          context: "background",
          message: "Paused after navigation to a restricted page.",
        }).toDiagnosticsEntry(nowFn());
        await deps.sessionStorage.setPickerState(tabId, null);
        await deps.sessionStorage.setState(tabId, "PAUSED_NEEDS_REARM", diag);
        return;
      }

      const maskEmails = await getMaskEmails();
      const channelToken = genToken();
      const injectRes = await injectFn({
        tabId,
        sessionId: session.sessionId,
        channelToken,
        maskEmails,
        url: currentUrl,
      });

      if (!injectRes.ok) {
        const isRevoked = isCrossOriginPermissionError(
          injectRes.error.code,
          injectRes.error.message,
        );
        const diag = new BugContextError({
          code: isRevoked ? "CROSS_ORIGIN_REVOKED" : "INJECTION_FAILED",
          context: "background",
          message: isRevoked
            ? "Paused after cross-origin navigation. Click the toolbar icon to resume."
            : injectRes.error.message,
        }).toDiagnosticsEntry(nowFn());

        await deps.sessionStorage.setPickerState(tabId, null);
        await deps.sessionStorage.setState(tabId, "PAUSED_NEEDS_REARM", diag);
      }
    },

    async handleTabActivated(tabId: number): Promise<void> {
      await deps.sessionStorage.setActiveTabId(tabId);
    },

    async handleTabRemoved(tabId: number): Promise<void> {
      await deps.sessionStorage.clearSession(tabId);
    },

    async handleRuntimeMessage(rawMsg: unknown, senderTabId?: number) {
      const contentMsg = parseContentToBgMessage(rawMsg);
      if (contentMsg) {
        if (senderTabId === undefined) {
          return { ok: true } as const;
        }
        const msg = contentMsg;
        switch (msg.type) {
          case "INGEST_BATCH": {
            const settings = await getSettings();
            await deps.sessionStorage.appendBatch(senderTabId, msg, settings);
            return { ok: true } as const;
          }
          case "ELEMENT_PICKED":
          case "PICKER_CANCELLED": {
            const current = await deps.sessionStorage.getSession(senderTabId);
            if (current.ok && current.value && current.value.sessionId === msg.sessionId) {
              if (msg.type === "ELEMENT_PICKED") {
                await deps.sessionStorage.setSelectedElement(senderTabId, msg.element);
              }
              await closePicker(
                senderTabId,
                msg.type === "ELEMENT_PICKED" ? "picked" : "cancelled",
              );
            }
            return { ok: true } as const;
          }
        }
      }

      const panelMsg = parsePanelToBgMessage(rawMsg);
      if (!panelMsg) {
        return undefined;
      }

      const msg = panelMsg;
      switch (msg.type) {
        case "GET_ACTIVE_TAB_STATUS": {
          const activeTab = await tabsApi.queryActive();
          if (!activeTab || activeTab.id === undefined) {
            return {
              ok: false,
              code: "NO_ACTIVE_TAB",
              message: "No active browser tab found.",
            } satisfies BgResponse;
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
          } satisfies BgResponse;
        }

        case "START_ELEMENT_PICKER": {
          try {
            await tabsApi.sendMessage(msg.tabId, { type: "START_PICKER" });
            await deps.sessionStorage.setPickerState(msg.tabId, {
              active: true,
              reason: "started",
              updatedAt: nowFn(),
            });
            return { ok: true, activeTabId: msg.tabId } satisfies BgResponse;
          } catch (error) {
            await closePicker(msg.tabId, "cancelled");
            return {
              ok: false,
              code: "INJECTION_FAILED",
              message: `Could not start element picker: ${unknownToErrorMessage(error)}`,
            } satisfies BgResponse;
          }
        }

        case "CANCEL_ELEMENT_PICKER": {
          try {
            await tabsApi.sendMessage(msg.tabId, { type: "CANCEL_PICKER" });
          } catch (error) {
            console.warn(
              "[BugContext] CANCEL_PICKER delivery skipped:",
              unknownToErrorMessage(error),
            );
          }
          await closePicker(msg.tabId, "cancelled");
          return { ok: true, activeTabId: msg.tabId } satisfies BgResponse;
        }

        case "CAPTURE_SCREENSHOT": {
          return deps.captureHandler.captureTabScreenshot(msg.tabId);
        }

        case "SAVE_SCREENSHOT": {
          await deps.sessionStorage.saveScreenshot(msg.tabId, msg.screenshot);
          return { ok: true, activeTabId: msg.tabId } satisfies BgResponse;
        }

        case "STOP_SESSION": {
          await deps.sessionStorage.setState(msg.tabId, "STOPPED");
          await deps.sessionStorage.setPickerState(msg.tabId, null);
          try {
            await tabsApi.sendMessage(msg.tabId, { type: "STOP_CAPTURE" });
          } catch (error) {
            console.warn(
              "[BugContext] STOP_CAPTURE delivery skipped:",
              unknownToErrorMessage(error),
            );
          }
          return { ok: true, activeTabId: msg.tabId } satisfies BgResponse;
        }

        case "CLEAR_SESSION": {
          await deps.sessionStorage.clearSession(msg.tabId);
          return { ok: true, activeTabId: msg.tabId } satisfies BgResponse;
        }
      }
    },
  };
}
