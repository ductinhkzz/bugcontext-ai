import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import type { CaptureSession } from "@/contracts";
import { EXTENSION_VERSION } from "@/contracts/version";
import {
  findActiveNormalTabId,
  launchExtensionContext,
  openSidePanelPage,
  triggerExtensionAction,
  waitForCaptureHooksReady,
} from "../tests/e2e/e2e-helpers";
import { startBugAppServers } from "../tests/fixtures/bug-app/server";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const SCREENSHOTS_DIR = path.join(REPO_ROOT, "store-assets/screenshots");

interface CompositeArgs {
  readonly appShotB64: string;
  readonly panelShotB64: string;
  readonly caption: string;
  readonly urlLabel: string;
}

async function renderFramedScreenshot(
  page: import("playwright").Page,
  args: CompositeArgs,
  outPath: string,
): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        width: 1280px;
        height: 800px;
        overflow: hidden;
        background: linear-gradient(135deg, #0b0f17 0%, #121824 100%);
        font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        color: #f8fafc;
        display: flex;
        flex-direction: column;
        padding: 20px 24px;
        gap: 14px;
      }
      .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 36px;
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 16px;
        font-weight: 700;
      }
      .pill {
        border: 1px solid rgba(74, 222, 128, 0.35);
        color: #4ade80;
        background: #10281e;
        border-radius: 999px;
        padding: 4px 12px;
        font-size: 12px;
        font-weight: 600;
      }
      .caption {
        font-size: 14px;
        color: #94a3b8;
      }
      .window {
        flex: 1;
        border-radius: 12px;
        border: 1px solid rgba(255, 255, 255, 0.08);
        background: #0b0f17;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      .chrome-bar {
        height: 34px;
        background: #121824;
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        display: flex;
        align-items: center;
        padding: 0 14px;
        gap: 10px;
        font-size: 12px;
        color: #94a3b8;
      }
      .dots { display: flex; gap: 6px; }
      .dot { width: 10px; height: 10px; border-radius: 50%; background: #334155; }
      .url {
        flex: 1;
        background: #0b0f17;
        border-radius: 6px;
        padding: 4px 10px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        color: #f8fafc;
      }
      .workspace {
        flex: 1;
        display: grid;
        grid-template-columns: 1fr 400px;
        min-height: 0;
      }
      .pane {
        height: 100%;
        width: 100%;
        overflow: hidden;
        background: #ffffff;
      }
      .pane-panel {
        border-left: 1px solid rgba(255, 255, 255, 0.06);
        background: #0b0f17;
      }
      img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top left;
      }
    </style>
  </head>
  <body>
    <div class="top">
      <div class="brand">
        <span>BugContext AI v${EXTENSION_VERSION}</span>
        <span class="caption">${args.caption}</span>
      </div>
      <div class="pill">100% Local · Zero chrome.debugger · Zero &lt;all_urls&gt;</div>
    </div>
    <div class="window">
      <div class="chrome-bar">
        <div class="dots"><div class="dot"></div><div class="dot"></div><div class="dot"></div></div>
        <div class="url">${args.urlLabel}</div>
      </div>
      <div class="workspace">
        <div class="pane"><img src="data:image/png;base64,${args.appShotB64}" /></div>
        <div class="pane pane-panel"><img src="data:image/png;base64,${args.panelShotB64}" /></div>
      </div>
    </div>
  </body>
</html>`,
    { waitUntil: "load" },
  );
  const png = await page.screenshot({
    type: "png",
    clip: { x: 0, y: 0, width: 1280, height: 800 },
  });
  writeFileSync(outPath, png);
}

export async function captureStoreScreenshots(): Promise<void> {
  if (!existsSync(path.join(REPO_ROOT, "dist/manifest.json"))) {
    throw new Error("dist/ not found. Run bun run build first.");
  }
  mkdirSync(SCREENSHOTS_DIR, { recursive: true });

  const server = await startBugAppServers();
  const ext = await launchExtensionContext();

  try {
    const appPage = await ext.context.newPage();
    await appPage.setViewportSize({ width: 830, height: 676 });
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext, { width: 400, height: 676 });
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(200);

    await appPage.fill('[data-testid="input-coupon"]', "SAVE20");
    await appPage.click('[data-testid="btn-checkout"]');
    await appPage.click('[data-testid="btn-console-err"]');
    await expect(panelPage.getByTestId("counter-network")).toContainText("1", { timeout: 5000 });
    await expect(panelPage.getByTestId("counter-console")).toContainText("1", { timeout: 5000 });

    const session = await ext.serviceWorker.evaluate(async (tabId) => {
      const raw = await chrome.storage.session.get(`session:${tabId}`);
      return (raw[`session:${tabId}`] as CaptureSession | undefined) ?? null;
    }, appTabId);

    if (session) {
      await ext.serviceWorker.evaluate(
        async ({ tabId, sessionId }) => {
          await chrome.storage.session.set({
            [`framework:${tabId}`]: {
              version: 1,
              sessionId,
              probedAt: Date.now(),
              status: "detected",
              framework: "react",
              frameworkVersion: "19.3.1",
              componentChain: ["CheckoutPage", "OrderForm"],
              stateKeys: ["couponCode", "isSubmitting"],
              rootSelector: "#root",
              redactions: 0,
            },
          });
        },
        { tabId: appTabId, sessionId: session.sessionId },
      );
    }

    const appShotB64 = (await appPage.screenshot({ type: "png" })).toString("base64");
    const shots: Array<{ readonly args: CompositeArgs; readonly outPath: string }> = [];

    // 1. Armed panel with live capture counters
    shots.push({
      args: {
        appShotB64,
        panelShotB64: (await panelPage.screenshot({ type: "png" })).toString("base64"),
        caption: "1. Armed activeTab session capturing repro steps, 500 APIs & console errors",
        urlLabel: "http://localhost:3000/checkout",
      },
      outPath: path.join(SCREENSHOTS_DIR, "01-armed-panel.png"),
    });

    // 2. Network detail with censor bars
    await panelPage.getByTestId("tab-network").click();
    await panelPage.getByTestId("row-network-1").click();
    shots.push({
      args: {
        appShotB64,
        panelShotB64: (await panelPage.screenshot({ type: "png" })).toString("base64"),
        caption: "2. Automatic at-source secret redaction across headers, URLs & JSON payloads",
        urlLabel: "http://localhost:3000/checkout",
      },
      outPath: path.join(SCREENSHOTS_DIR, "02-network-censor.png"),
    });
    await panelPage.keyboard.press("Escape");

    // 3. Annotated screenshot preview with burned-in redact + step badges
    await panelPage.getByTestId("btn-screenshot").click();
    await expect(panelPage.getByTestId("tab-preview")).toHaveAttribute("aria-selected", "true", {
      timeout: 8000,
    });
    await panelPage.getByTestId("btn-annotate").click();
    const canvas = panelPage.getByTestId("annotator-canvas");
    await expect(canvas).toBeVisible();
    await panelPage.getByTestId("tool-redact").click();
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    if (box) {
      await panelPage.mouse.move(box.x + 24, box.y + 40);
      await panelPage.mouse.down();
      await panelPage.mouse.move(box.x + 150, box.y + 92);
      await panelPage.mouse.up();
      await panelPage.getByTestId("tool-badge").click();
      await canvas.scrollIntoViewIfNeeded();
      const badgeBox = await canvas.boundingBox();
      if (badgeBox) {
        await panelPage.mouse.click(badgeBox.x + 70, badgeBox.y + 28);
      }
    }
    await panelPage.getByTestId("tool-done").click();
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    shots.push({
      args: {
        appShotB64,
        panelShotB64: (await panelPage.screenshot({ type: "png" })).toString("base64"),
        caption: "3. Local OffscreenCanvas annotator with burned-in pixel redaction & step badges",
        urlLabel: "http://localhost:3000/checkout",
      },
      outPath: path.join(SCREENSHOTS_DIR, "03-annotated-preview.png"),
    });

    // 4. Copy prompt toast + Playwright export
    await panelPage.getByTestId("btn-copy-prompt").click();
    await expect(panelPage.getByTestId("btn-copy-prompt")).toContainText("Copied");
    shots.push({
      args: {
        appShotB64,
        panelShotB64: (await panelPage.screenshot({ type: "png" })).toString("base64"),
        caption: "4. 1-click AI Prompt copy for Cursor & Claude + offline .zip / Playwright export",
        urlLabel: "http://localhost:3000/checkout",
      },
      outPath: path.join(SCREENSHOTS_DIR, "04-copy-prompt.png"),
    });

    // 5. Settings & zero permission warnings
    await panelPage.locator('button[aria-label="Open settings"]').click();
    await expect(panelPage.getByTestId("settings-sheet")).toBeVisible();
    shots.push({
      args: {
        appShotB64,
        panelShotB64: (await panelPage.screenshot({ type: "png" })).toString("base64"),
        caption: "5. Minimal MV3 permissions, opt-in Playwright export & dark tonal UI",
        urlLabel: "https://bugcontext.dev/privacy",
      },
      outPath: path.join(SCREENSHOTS_DIR, "05-trust-and-settings.png"),
    });

    const framePage = await ext.context.newPage();
    for (const shot of shots) {
      await renderFramedScreenshot(framePage, shot.args, shot.outPath);
    }
  } finally {
    await ext.close();
    await server.close();
  }
}

if (import.meta.main) {
  await captureStoreScreenshots();
  console.log("Captured 5 store-assets/screenshots/*.png (1280x800).");
}
