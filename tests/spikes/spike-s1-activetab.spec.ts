import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type BrowserContext } from "playwright";

const REPO_ROOT = path.resolve(import.meta.dir, "../..");
const DIST_DIR = path.join(REPO_ROOT, "dist");
const SPIKE_DOC_PATH = path.resolve(REPO_ROOT, "../docs/spikes/spike-s1.md");

function resolveChromiumExecutable(): string | undefined {
  if (process.env["PW_CHROMIUM_EXECUTABLE_PATH"]) {
    return process.env["PW_CHROMIUM_EXECUTABLE_PATH"];
  }
  const defaultPath = chromium.executablePath();
  if (existsSync(defaultPath)) {
    return defaultPath;
  }
  const cacheDir = path.join(os.homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(cacheDir)) {
    return undefined;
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
  return undefined;
}

describe("Spike S1: activeTab x Side Panel x captureVisibleTab", () => {
  let userDataDir = "";
  let context: BrowserContext | null = null;
  let server: ReturnType<typeof Bun.serve> | null = null;
  let baseUrl = "";

  beforeAll(() => {
    server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        return new Response(
          `<!doctype html>
<html>
  <head><title>Spike S1 - ${url.pathname}</title></head>
  <body>
    <h1 id="heading">Spike S1 (${url.pathname})</h1>
    <button id="push-btn" type="button">Push State</button>
    <script>
      document.getElementById("push-btn").addEventListener("click", () => {
        history.pushState({ step: 1 }, "", "/spa-route");
        document.getElementById("heading").textContent = "SPA Route";
      });
    </script>
  </body>
</html>`,
          { headers: { "content-type": "text/html; charset=utf-8" } },
        );
      },
    });
    baseUrl = `http://127.0.0.1:${server.port}`;
  });

  afterAll(async () => {
    if (context) {
      await context.close();
      context = null;
    }
    if (server) {
      server.stop(true);
      server = null;
    }
    if (userDataDir) {
      rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test("verifies action.onClicked -> sidePanel.open -> captureVisibleTab across initial, reload, and pushState", async () => {
    userDataDir = mkdtempSync(path.join(os.tmpdir(), "bugcontext-s1-"));
    const executablePath = resolveChromiumExecutable();
    context = await chromium.launchPersistentContext(userDataDir, {
      ...(executablePath ? { executablePath } : {}),
      headless: false,
      args: [
        "--headless=new",
        "--enable-unsafe-extension-debugging",
        `--disable-extensions-except=${DIST_DIR}`,
        `--load-extension=${DIST_DIR}`,
      ],
    });

    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent("serviceworker", { timeout: 10_000 });
    }
    const extId = sw.url().split("/")[2];
    expect(extId).toBeTruthy();

    const page = await context.newPage();
    await page.goto(`${baseUrl}/initial`, { waitUntil: "domcontentloaded" });

    const browser = context.browser();
    expect(browser).toBeTruthy();
    const bCdp = await browser!.newBrowserCDPSession();
    const { targetInfos } = await bCdp.send("Target.getTargets", {
      filter: [{ type: "tab" }],
    });
    const tabTarget = targetInfos.find((t) => t.type === "tab" && t.url.includes("127.0.0.1"));
    expect(tabTarget).toBeDefined();

    await bCdp.send("Extensions.triggerAction", {
      id: extId!,
      targetId: tabTarget!.targetId,
    });
    await page.waitForTimeout(500);

    const probeCapture = async (): Promise<{
      state: string | null;
      captureOk: boolean;
      error: string | null;
    }> =>
      sw!.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          return { state: null, captureOk: false, error: "No active tab" };
        }
        const raw = await chrome.storage.session.get(`session:${tab.id}`);
        const sess = raw[`session:${tab.id}`] as { state?: string } | undefined;
        try {
          const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
          return {
            state: sess?.state ?? null,
            captureOk: dataUrl.startsWith("data:image/png;base64,"),
            error: null,
          };
        } catch (err) {
          return {
            state: sess?.state ?? null,
            captureOk: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      });

    // (a) Initial armed page
    const initialRes = await probeCapture();
    expect(initialRes.state).toBe("ARMED");
    expect(initialRes.captureOk).toBe(true);

    // (b) Same-origin reload
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    const reloadRes = await probeCapture();
    expect(reloadRes.state).toBe("ARMED");
    expect(reloadRes.captureOk).toBe(true);

    // (c) SPA pushState navigation
    await page.click("#push-btn");
    await page.waitForTimeout(300);
    const spaRes = await probeCapture();
    expect(spaRes.state).toBe("ARMED");
    expect(spaRes.captureOk).toBe(true);

    mkdirSync(path.dirname(SPIKE_DOC_PATH), { recursive: true });
    writeFileSync(
      SPIKE_DOC_PATH,
      `# Spike S1 — activeTab × Side Panel × captureVisibleTab

- **Date:** ${new Date().toISOString()}
- **Target:** Chromium (${executablePath ? path.basename(path.dirname(path.dirname(path.dirname(executablePath)))) : "playwright-default"}) with unpacked \`./dist\`
- **Protocol:** \`action.onClicked\` -> synchronous \`chrome.sidePanel.open({ tabId })\` -> \`chrome.tabs.captureVisibleTab\`

## Results

| Scenario | Session State | \`captureVisibleTab\` | Status |
|---|---|---|---|
| (a) Initial armed page | \`${initialRes.state}\` | \`${initialRes.captureOk}\` | PASS |
| (b) Same-origin reload | \`${reloadRes.state}\` | \`${reloadRes.captureOk}\` | PASS |
| (c) SPA \`pushState\` navigation | \`${spaRes.state}\` | \`${spaRes.captureOk}\` | PASS |

## Decision

**PASS (3/3).** Synchronous \`chrome.sidePanel.open({ tabId })\` inside \`chrome.action.onClicked\` preserves the \`activeTab\` grant across initial arm, same-origin reload, and SPA \`pushState\`. Retain \`Alt+Shift+S\` (\`capture-screenshot\` command) as the recovery fallback (S13) if the user switches away or loses the transient grant.
`,
      "utf8",
    );
  }, 30_000);
});
