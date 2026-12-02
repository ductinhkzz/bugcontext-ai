import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page, type Worker } from "playwright";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(CURRENT_DIR, "../..");
export const DIST_DIR = path.join(REPO_ROOT, "dist");

export function resolveChromiumExecutable(): string | undefined {
  if (process.env["PW_CHROMIUM_EXECUTABLE_PATH"]) {
    return process.env["PW_CHROMIUM_EXECUTABLE_PATH"];
  }
  const defaultPath = chromium.executablePath();
  if (existsSync(defaultPath)) {
    return defaultPath;
  }
  const cacheDirs = [
    path.join(os.homedir(), "Library/Caches/ms-playwright"),
    path.join("/Users", os.userInfo().username, "Library/Caches/ms-playwright"),
  ];
  for (const cacheDir of cacheDirs) {
    if (!existsSync(cacheDir)) {
      continue;
    }
    const dirs = readdirSync(cacheDir)
      .filter((d) => d.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = path.join(
        cacheDir,
        dir,
        "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      );
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

export interface ExtensionContextHandle {
  readonly context: BrowserContext;
  readonly serviceWorker: Worker;
  readonly extensionId: string;
  readonly close: () => Promise<void>;
}

export async function launchExtensionContext(): Promise<ExtensionContextHandle> {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), "bugcontext-e2e-"));
  const executablePath = resolveChromiumExecutable();
  const context = await chromium.launchPersistentContext(userDataDir, {
    ...(executablePath ? { executablePath } : {}),
    headless: false,
    args: [
      "--headless=new",
      "--enable-unsafe-extension-debugging",
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
    ],
    permissions: ["clipboard-read", "clipboard-write"],
  });

  let [serviceWorker] = context.serviceWorkers();
  if (!serviceWorker) {
    serviceWorker = await context.waitForEvent("serviceworker", { timeout: 10_000 });
  }
  const extensionId = serviceWorker.url().split("/")[2];
  if (!extensionId) {
    throw new Error("Could not extract extensionId from service worker URL");
  }

  return {
    context,
    serviceWorker,
    extensionId,
    close: async () => {
      await context.close();
      rmSync(userDataDir, { recursive: true, force: true });
    },
  };
}

export async function triggerExtensionAction(
  handle: ExtensionContextHandle,
  targetUrlSubstring: string,
): Promise<void> {
  const browser = handle.context.browser();
  if (!browser) {
    throw new Error("Missing browser instance on persistent context");
  }
  const bCdp = await browser.newBrowserCDPSession();
  const { targetInfos } = await bCdp.send("Target.getTargets", {
    filter: [{ type: "tab" }],
  });
  const tabTarget = targetInfos.find((t) => t.type === "tab" && t.url.includes(targetUrlSubstring));
  if (!tabTarget) {
    throw new Error(`No tab target found matching ${targetUrlSubstring}`);
  }
  await bCdp.send("Extensions.triggerAction", {
    id: handle.extensionId,
    targetId: tabTarget.targetId,
  });
}

export async function openSidePanelPage(
  handle: ExtensionContextHandle,
  viewport: { width: number; height: number } = { width: 400, height: 720 },
): Promise<Page> {
  const panelUrl = `chrome-extension://${handle.extensionId}/sidepanel.html`;
  const pagePromise = handle.context.waitForEvent("page", {
    predicate: (p) => p.url().startsWith(panelUrl),
    timeout: 10_000,
  });

  await handle.serviceWorker.evaluate(
    async ({ url, width, height }) => {
      await chrome.windows.create({
        url,
        type: "popup",
        width,
        height,
      });
    },
    { url: panelUrl, width: viewport.width, height: viewport.height },
  );

  const panelPage = await pagePromise;
  await panelPage.setViewportSize(viewport);
  await panelPage.waitForSelector('[data-testid="status-strip"]');
  // Wait for initial GET_ACTIVE_TAB_STATUS on panel mount to settle before caller triggers action
  await panelPage.waitForTimeout(250);
  return panelPage;
}

export async function waitForCaptureHooksReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      typeof (globalThis as Record<symbol, unknown>)[Symbol.for("bugcontext.armMain")] ===
      "function",
    undefined,
    { timeout: 10_000 },
  );
}

export async function findActiveNormalTabId(handle: ExtensionContextHandle): Promise<number> {
  const tabId = await handle.serviceWorker.evaluate(async () => {
    const tabs = await chrome.tabs.query({ active: true, windowType: "normal" });
    return tabs[0]?.id ?? null;
  });
  if (tabId === null) {
    throw new Error("No active normal tab found");
  }
  return tabId;
}

export async function pointPanelAtTab(
  handle: ExtensionContextHandle,
  tabId: number,
): Promise<void> {
  await handle.serviceWorker.evaluate(async (id) => {
    await chrome.storage.session.set({ activeTabId: id });
  }, tabId);
}
