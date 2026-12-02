import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";
import { BugBundleSchema, type AnnotationRecord, type CaptureSession } from "@/contracts";
import { startBugAppServers, type BugAppServerHandle } from "../fixtures/bug-app/server";
import {
  findActiveNormalTabId,
  launchExtensionContext,
  openSidePanelPage,
  triggerExtensionAction,
  waitForCaptureHooksReady,
  type ExtensionContextHandle,
} from "./e2e-helpers";

test.describe("E2E M2 Annotator, Burn-in Redaction, Framework/Rejection UI & Playwright Export", () => {
  let server: BugAppServerHandle;
  let ext: ExtensionContextHandle;

  test.beforeEach(async () => {
    server = await startBugAppServers();
    ext = await launchExtensionContext();
  });

  test.afterEach(async () => {
    if (ext) await ext.close();
    if (server) await server.close();
  });

  test("annotates screenshot with rect/redact/badges, burns in redaction, locks shotbase (INV-M2-5), exports Playwright spec, and keeps CLS === 0", async () => {
    const appPage = await ext.context.newPage();
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext, { width: 360, height: 680 });
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(200);

    // Install CLS observer before capture -> annotate -> copy -> export
    await panelPage.evaluate(() => {
      const w = window as unknown as { __bcM2Cls?: number };
      w.__bcM2Cls = 0;
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
          if (!shift.hadRecentInput) {
            w.__bcM2Cls = (w.__bcM2Cls ?? 0) + (shift.value ?? 0);
          }
        }
      });
      obs.observe({ type: "layout-shift", buffered: false });
    });

    // Reproduce steps, network failure, and unhandled rejection on fixture page
    await appPage.fill('[data-testid="input-coupon"]', "SAVE20");
    await appPage.click('[data-testid="btn-checkout"]');
    await appPage.evaluate(() => {
      void Promise.reject(new Error("Async checkout token expired 12345"));
    });

    await expect(panelPage.getByTestId("counter-steps")).toContainText(/[1-9]/, { timeout: 5000 });
    await expect(panelPage.getByTestId("counter-console")).toContainText("1", { timeout: 5000 });

    // Verify REJECTION chip renders in Console tab and DetailSheet
    await panelPage.getByTestId("tab-console").click();
    await expect(panelPage.getByTestId("rejection-badge").first()).toHaveText("REJECTION");
    await panelPage.getByTestId("row-console-1").click();
    await expect(panelPage.getByTestId("detail-sheet")).toContainText("REJECTION");
    await panelPage.keyboard.press("Escape");

    // Seed synthetic framework context for tab to verify FrameworkBadge rendering
    const sessionBefore = await ext.serviceWorker.evaluate(async (tabId) => {
      const raw = await chrome.storage.session.get(`session:${tabId}`);
      return (raw[`session:${tabId}`] as CaptureSession | undefined) ?? null;
    }, appTabId);
    expect(sessionBefore).not.toBeNull();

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
      { tabId: appTabId, sessionId: sessionBefore!.sessionId },
    );

    // Capture screenshot -> auto-switches to Preview tab
    await panelPage.getByTestId("btn-screenshot").click();
    await expect(panelPage.getByTestId("tab-preview")).toHaveAttribute("aria-selected", "true", {
      timeout: 8000,
    });
    await expect(panelPage.getByTestId("framework-badge")).toContainText("React 19.3.1");
    await expect(panelPage.getByTestId("framework-badge")).toContainText("couponCode");

    // Open lazy Annotator
    await panelPage.getByTestId("btn-annotate").click();
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", "S18");
    await expect(panelPage.getByTestId("annotator-toolbar")).toBeVisible();
    await expect(panelPage.getByTestId("annotator-canvas")).toBeVisible();

    // Verify toolbar fixed 104px height and >= 48x48px hitboxes
    const toolbarMetrics = await panelPage.evaluate(() => {
      const tb = document.querySelector('[data-testid="annotator-toolbar"]');
      const tbRect = tb?.getBoundingClientRect();
      const btns = Array.from(tb?.querySelectorAll("button") ?? []).map((b) => {
        const r = b.getBoundingClientRect();
        return { testId: b.getAttribute("data-testid"), width: r.width, height: r.height };
      });
      return { height: tbRect?.height ?? 0, btns };
    });
    expect(Math.round(toolbarMetrics.height)).toBe(104);
    expect(toolbarMetrics.btns).toHaveLength(8);
    for (const btn of toolbarMetrics.btns) {
      expect(btn.width, `${btn.testId} width`).toBeGreaterThanOrEqual(48);
      expect(btn.height, `${btn.testId} height`).toBeGreaterThanOrEqual(48);
    }

    const canvas = panelPage.getByTestId("annotator-canvas");
    const getCanvasBox = async () => {
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      if (!box) throw new Error("Missing canvas boundingBox");
      return box;
    };

    // Draw rectangle highlight
    await panelPage.getByTestId("tool-rect").click();
    const rectBox = await getCanvasBox();
    await panelPage.mouse.move(rectBox.x + 20, rectBox.y + 20);
    await panelPage.mouse.down();
    await panelPage.mouse.move(rectBox.x + 120, rectBox.y + 80);
    await panelPage.mouse.up();

    // Draw redact region
    await panelPage.getByTestId("tool-redact").click();
    const redactBox = await getCanvasBox();
    await panelPage.mouse.move(redactBox.x + 30, redactBox.y + 90);
    await panelPage.mouse.down();
    await panelPage.mouse.move(redactBox.x + 160, redactBox.y + 140);
    await panelPage.mouse.up();

    // Place 2 numbered badges and link Badge 1 to step #1
    await panelPage.getByTestId("tool-badge").click();
    const badgeBox = await getCanvasBox();
    await panelPage.mouse.click(badgeBox.x + 70, badgeBox.y + 50);
    const firstStepVal = await panelPage
      .locator('[data-testid="select-badge-step"] option')
      .nth(1)
      .getAttribute("value");
    expect(firstStepVal).toBeTruthy();
    await panelPage.getByTestId("select-badge-step").selectOption(firstStepVal!);
    const badgeBox2 = await getCanvasBox();
    await panelPage.mouse.click(badgeBox2.x + 140, badgeBox2.y + 55);

    // Finish annotating
    await panelPage.getByTestId("tool-done").click();
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    await expect(panelPage.locator("#tabpanel-preview pre")).toContainText(
      `Screenshot badge 1 = step #${firstStepVal}`,
    );

    // Enable Playwright export in SettingsSheet
    await expect(panelPage.getByTestId("btn-copy-playwright")).toBeDisabled();
    await panelPage.locator('button[aria-label="Open settings"]').click();
    await panelPage.getByTestId("switch-enable-playwright").click();
    await expect(panelPage.getByTestId("switch-enable-playwright")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await panelPage.locator('button[aria-label="Close settings"]').click();

    // Copy Playwright .spec.ts (text-only clipboard write)
    await expect(panelPage.getByTestId("btn-copy-playwright")).toBeEnabled();
    await panelPage.getByTestId("btn-copy-playwright").click();
    await expect(panelPage.getByTestId("toast")).toContainText("Playwright test copied");
    const copiedSpec = await panelPage.evaluate(() => navigator.clipboard.readText());
    expect(copiedSpec).toContain('import { test, expect } from "@playwright/test";');
    expect(copiedSpec).toContain("repro:");

    // Export .zip -> burns in redact ops, includes repro.spec.ts, drops shotbase & locks record (INV-M2-5)
    const downloadPromise = panelPage.waitForEvent("download");
    await panelPage.getByTestId("btn-export-zip").click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const entries = unzipSync(new Uint8Array(readFileSync(downloadPath!)));

    expect(entries["bug-prompt.md"]).toBeDefined();
    expect(entries["bug-bundle.json"]).toBeDefined();
    expect(entries["repro.spec.ts"]).toBeDefined();
    expect(
      entries["annotated-screenshot.png"] ?? entries["annotated-screenshot.webp"],
    ).toBeDefined();

    const bundleJson = JSON.parse(new TextDecoder().decode(entries["bug-bundle.json"]!));
    const parsedBundle = BugBundleSchema.safeParse(bundleJson);
    expect(parsedBundle.success).toBe(true);
    if (parsedBundle.success && parsedBundle.data.schemaVersion === 1.1) {
      expect(parsedBundle.data.annotations?.ops.some((op) => op.type === "redact")).toBe(true);
      expect(parsedBundle.data.annotations?.ops.some((op) => op.type === "badge")).toBe(true);
      expect(parsedBundle.data.playwrightSpec).toContain("test(");
      expect(parsedBundle.data.framework?.framework).toBe("react");
    }

    // Verify INV-M2-5: shotbase dropped and annotation record locked
    const postExportExtras = await ext.serviceWorker.evaluate(async (tabId) => {
      const data = await chrome.storage.session.get([`shotbase:${tabId}`, `annotation:${tabId}`]);
      return {
        hasShotbase: data[`shotbase:${tabId}`] !== undefined,
        ann: (data[`annotation:${tabId}`] as AnnotationRecord | undefined) ?? null,
      };
    }, appTabId);
    expect(postExportExtras.hasShotbase).toBe(false);
    expect(postExportExtras.ann?.locked).toBe(true);
    await expect(panelPage.getByTestId("btn-annotate")).toBeDisabled();

    const totalCls = await panelPage.evaluate(() => {
      const w = window as unknown as { __bcM2Cls?: number };
      return w.__bcM2Cls ?? 0;
    });
    expect(totalCls).toBe(0);
  });
});
