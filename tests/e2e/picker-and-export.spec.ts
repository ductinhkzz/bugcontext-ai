import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";
import { BugBundleSchema, type CaptureSession } from "@/contracts";
import { startBugAppServers, type BugAppServerHandle } from "../fixtures/bug-app/server";
import {
  findActiveNormalTabId,
  launchExtensionContext,
  openSidePanelPage,
  triggerExtensionAction,
  waitForCaptureHooksReady,
  type ExtensionContextHandle,
} from "./e2e-helpers";

test.describe("E2E Element Picker, Screenshot Highlight, Copy Prompt & .zip Export (W8-W9)", () => {
  let server: BugAppServerHandle;
  let ext: ExtensionContextHandle;

  test.beforeEach(async () => {
    server = await startBugAppServers();
    ext = await launchExtensionContext();
  });

  test.afterEach(async () => {
    await ext.close();
    await server.close();
  });

  test("cancels S4 cleanly on Esc, picks target element, draws screenshot highlight, copies prompt, and exports valid .zip", async () => {
    const appPage = await ext.context.newPage();
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext);
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(200);

    // 1. Enter S4 picking mode, then cancel via Escape on host page -> exits S4 cleanly
    await panelPage.getByTestId("btn-pick").click();
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", "S4");
    await appPage.bringToFront();
    await appPage.keyboard.press("Escape");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
      { timeout: 5000 },
    );

    // 2. Re-enter picker, click target-card element, and capture screenshot
    await panelPage.getByTestId("btn-pick").click();
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", "S4");
    await appPage.bringToFront();
    const targetCard = appPage.locator('[data-testid="target-card"]');
    const targetBox = await targetCard.boundingBox();
    expect(targetBox).not.toBeNull();
    if (!targetBox) {
      throw new Error("target-card boundingBox was null");
    }
    const centerX = targetBox.x + targetBox.width / 2;
    const centerY = targetBox.y + targetBox.height / 2;
    await appPage.mouse.move(centerX, centerY);
    await appPage.mouse.click(centerX, centerY);

    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
      { timeout: 5000 },
    );

    // Trigger 500 + console error so prompt & zip contain rich capture data
    await appPage.click('[data-testid="btn-checkout"]');
    await appPage.click('[data-testid="btn-console-err"]');
    await expect(panelPage.getByTestId("counter-network")).toContainText("1", { timeout: 5000 });
    await expect(panelPage.getByTestId("counter-console")).toContainText("1", { timeout: 5000 });

    // Capture annotated screenshot -> auto-switches to Preview tab
    await panelPage.getByTestId("btn-screenshot").click();
    await expect(panelPage.getByTestId("tab-preview")).toHaveAttribute("aria-selected", "true", {
      timeout: 8000,
    });

    const session = await ext.serviceWorker.evaluate(async (tabId) => {
      const raw = await chrome.storage.session.get(`session:${tabId}`);
      return (raw[`session:${tabId}`] as CaptureSession | undefined) ?? null;
    }, appTabId);
    expect(session?.selectedElement?.primary).toContain("target-card");
    expect(session?.screenshot?.highlight).toBeDefined();
    expect(session?.screenshot?.pngDataUrl.startsWith("data:image/png;base64,")).toBe(true);

    // Verify blue (#1D4ED8) highlight pixels exist on the annotated screenshot canvas
    const hasHighlightPixels = await panelPage.evaluate(async (dataUrl) => {
      const img = new Image();
      img.src = dataUrl;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Image decode failed"));
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return false;
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let blueStrokePixels = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i] ?? 0;
        const g = pixels[i + 1] ?? 0;
        const b = pixels[i + 2] ?? 0;
        if (r < 60 && g > 50 && g < 110 && b > 180) {
          blueStrokePixels += 1;
        }
      }
      return blueStrokePixels > 20;
    }, session?.screenshot?.pngDataUrl ?? "");
    expect(hasHighlightPixels).toBe(true);

    // 3. Copy AI Prompt & verify clipboard contents
    await panelPage.bringToFront();
    await panelPage.getByTestId("btn-copy-prompt").click();
    await expect(panelPage.getByTestId("btn-copy-prompt").getByText("Copied!")).toBeVisible({
      timeout: 5000,
    });

    const clipboardText = await panelPage.evaluate(async () => {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        if (item.types.includes("text/plain")) {
          const blob = await item.getType("text/plain");
          return await blob.text();
        }
      }
      return navigator.clipboard.readText();
    });
    expect(clipboardText).toContain("/api/checkout");
    expect(clipboardText).toContain("500");
    expect(clipboardText).toContain("target-card");
    expect(clipboardText).not.toContain("sk_live_51BugContextFixtureSecretKey1234");
    expect(clipboardText).not.toContain("secret_fixture_client_12345");

    // 4. Export .zip & validate contents against BugBundleSchema
    const downloadPromise = panelPage.waitForEvent("download");
    await panelPage.getByTestId("btn-export-zip").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^bugcontext-.*\.zip$/);

    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const zipBytes = new Uint8Array(readFileSync(downloadPath!));
    const entries = unzipSync(zipBytes);

    expect(entries["bug-prompt.md"]).toBeDefined();
    expect(entries["bug-bundle.json"]).toBeDefined();
    expect(entries["annotated-screenshot.png"]).toBeDefined();

    const pngHeader = Array.from(entries["annotated-screenshot.png"]!.slice(0, 4));
    expect(pngHeader).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const parsedBundle = BugBundleSchema.safeParse(
      JSON.parse(new TextDecoder().decode(entries["bug-bundle.json"]!)),
    );
    expect(parsedBundle.success).toBe(true);
  });
});
