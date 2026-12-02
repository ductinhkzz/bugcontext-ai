import { expect, test } from "@playwright/test";
import { startBugAppServers, type BugAppServerHandle } from "../fixtures/bug-app/server";
import {
  findActiveNormalTabId,
  launchExtensionContext,
  openSidePanelPage,
  pointPanelAtTab,
  triggerExtensionAction,
  type ExtensionContextHandle,
} from "./e2e-helpers";

test.describe("E2E Failure Boundaries (S0, S11, S12)", () => {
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

  test("renders S0 on ungranted normal tab, S12 on chrome://settings, and S11 on cross-origin navigation preserving data", async () => {
    // 1. Ungranted normal tab -> S0 (Idle instruction card, zero dead Start button)
    const appPage = await ext.context.newPage();
    const fixtureUrl = `${server.primaryUrl}/?crossOrigin=${encodeURIComponent(server.crossOriginUrl)}`;
    await appPage.goto(fixtureUrl, { waitUntil: "domcontentloaded" });
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext);
    await pointPanelAtTab(ext, appTabId);

    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", "S0");
    await expect(panelPage.getByTestId("idle-instructions")).toBeVisible();

    // 2. Restricted page (chrome://settings) -> S12
    const restrictedPage = await ext.context.newPage();
    await restrictedPage.goto("chrome://settings", { waitUntil: "domcontentloaded" });
    await triggerExtensionAction(ext, "chrome://settings");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", "S12");

    // 3. Arm fixture tab, capture a network failure, then navigate cross-origin -> S11 with preserved data
    await appPage.bringToFront();
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );

    await appPage.click('[data-testid="btn-checkout"]');
    await expect(panelPage.getByTestId("counter-network")).toContainText("1", {
      timeout: 5000,
    });

    await appPage.click('[data-testid="link-cross-origin"]');
    await expect(appPage.locator("h1")).toHaveText("External Origin");

    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", "S11", {
      timeout: 5000,
    });
    // Captured data must be preserved after cross-origin pause
    await expect(panelPage.getByTestId("counter-network")).toContainText("1");
  });
});
