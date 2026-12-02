import { expect, test } from "@playwright/test";
import type { CaptureSession } from "@/contracts";
import { startBugAppServers, type BugAppServerHandle } from "../fixtures/bug-app/server";
import {
  findActiveNormalTabId,
  launchExtensionContext,
  openSidePanelPage,
  triggerExtensionAction,
  waitForCaptureHooksReady,
  type ExtensionContextHandle,
} from "./e2e-helpers";

test.describe("E2E M2 Unhandled Rejection Normalization & Deduplication", () => {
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

  test("groups repeated Error rejections with normalized frames, captures non-Error rejections, and redacts secrets", async () => {
    const appPage = await ext.context.newPage();
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext, { width: 400, height: 700 });
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(200);

    // Emit 3 similar Error rejections (varying request IDs + embedded secret) and 1 non-Error rejection
    await appPage.evaluate(() => {
      function triggerRejectedAuth(reqId: string): void {
        void Promise.reject(
          new Error(
            `Auth refresh failed for ${reqId} bearer sk_live_51BugContextFixtureSecretKey1234`,
          ),
        );
      }
      for (const reqId of ["req-101", "req-202", "req-303"]) {
        triggerRejectedAuth(reqId);
      }
      void Promise.reject("Non-error string rejection 98765");
    });

    await expect(panelPage.getByTestId("counter-console")).toContainText("2", { timeout: 6000 });

    const session = await ext.serviceWorker.evaluate(async (tabId) => {
      const raw = await chrome.storage.session.get(`session:${tabId}`);
      return (raw[`session:${tabId}`] as CaptureSession | undefined) ?? null;
    }, appTabId);
    expect(session).not.toBeNull();
    expect(session?.consoleIssues.length).toBe(2);

    const errGroup = session?.consoleIssues.find((c) => c.rejection?.nonError === false);
    const strGroup = session?.consoleIssues.find((c) => c.rejection?.nonError === true);
    expect(errGroup?.count).toBe(3);
    expect(errGroup?.topFrames.length).toBeLessThanOrEqual(5);
    expect(strGroup?.count).toBe(1);
    expect(JSON.stringify(session)).not.toContain("sk_live_51BugContextFixtureSecretKey1234");

    await panelPage.getByTestId("tab-console").click();
    await expect(panelPage.getByTestId("rejection-badge")).toHaveCount(2);
    const errorRejectionRow = panelPage
      .locator('[data-testid^="row-console-"]')
      .filter({ hasText: "Auth refresh failed" });
    await expect(errorRejectionRow).toContainText("REJECTION");
    await expect(errorRejectionRow).toContainText("×3");

    await errorRejectionRow.click();
    await expect(panelPage.getByTestId("detail-sheet")).toContainText("REJECTION");
    await panelPage.keyboard.press("Escape");

    // Prompt marks rejection clearly and does not leak secret
    await panelPage.getByTestId("btn-copy-prompt").click();
    await expect(panelPage.getByTestId("btn-copy-prompt")).toContainText("Copied");
    const prompt = await panelPage.evaluate(() => navigator.clipboard.readText());
    expect(prompt).toContain("[rejection]");
    expect(prompt).toContain("[rejection:non-error]");
    expect(prompt).not.toContain("sk_live_51BugContextFixtureSecretKey1234");
  });
});
