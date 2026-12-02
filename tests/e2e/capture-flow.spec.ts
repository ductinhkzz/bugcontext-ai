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

test.describe("E2E Capture Flow (W1-W7)", () => {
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

  test("arms without chrome.debugger, ignores password/cc inputs, redacts 500 API & dedupes console errors, survives same-origin nav", async () => {
    const manifestPerms = await ext.serviceWorker.evaluate(() => {
      const m = chrome.runtime.getManifest();
      return {
        permissions: m.permissions ?? [],
        hostPermissions: m.host_permissions ?? [],
      };
    });
    expect(manifestPerms.permissions).not.toContain("debugger");
    expect(manifestPerms.hostPermissions).toEqual([]);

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

    // Type sensitive password & credit card (must NEVER be captured) plus safe coupon input
    await appPage.fill('[data-testid="input-password"]', "SuperSecretPass!42");
    await appPage.fill('[data-testid="input-cc"]', "4111222233334444");
    await appPage.fill('[data-testid="input-coupon"]', "SAVE20");
    await appPage.waitForTimeout(700);

    // Trigger 500 API failure containing bearer token, query token, email, and stripe key
    await appPage.click('[data-testid="btn-checkout"]');
    await expect(appPage.locator("#status-out")).toHaveText("HTTP 500");

    // Trigger 3 duplicate console errors with varying UUIDs/attempt numbers
    await appPage.click('[data-testid="btn-console-err"]');
    await appPage.click('[data-testid="btn-console-err"]');
    await appPage.click('[data-testid="btn-console-err"]');

    // Wait for batch sender flush (1s interval)
    await expect
      .poll(async () => {
        const netText = await panelPage.getByTestId("counter-network").textContent();
        const conText = await panelPage.getByTestId("counter-console").textContent();
        return { netText, conText };
      })
      .toEqual({
        netText: expect.stringContaining("1"),
        conText: expect.stringContaining("1"),
      });

    const session = await ext.serviceWorker.evaluate(async (tabId) => {
      const raw = await chrome.storage.session.get(`session:${tabId}`);
      return (raw[`session:${tabId}`] as CaptureSession | undefined) ?? null;
    }, appTabId);

    expect(session).not.toBeNull();
    const serialized = JSON.stringify(session);

    // Password & CC values and targets must never appear in captured data
    expect(serialized).not.toContain("SuperSecretPass!42");
    expect(serialized).not.toContain("4111222233334444");
    expect(serialized).not.toContain("input-password");
    expect(serialized).not.toContain("input-cc");

    // Raw secrets in network request/response must be redacted at source
    expect(serialized).not.toContain("tok_secret_query_999");
    expect(serialized).not.toContain("sk_live_51BugContextFixtureSecretKey1234");
    expect(serialized).not.toContain("secret_fixture_client_12345");
    expect(serialized).not.toContain("FixturePassword!99");
    expect(serialized).not.toContain("buyer@example.com");

    // Console errors should be deduplicated into 1 issue with count === 3
    expect(session?.consoleIssues.length).toBe(1);
    expect(session?.consoleIssues[0]?.count).toBe(3);

    // Trust bar should show >= 1 redacted secrets
    const redactionCountText = await panelPage.getByTestId("redaction-count").textContent();
    expect(Number(redactionCountText ?? "0")).toBeGreaterThan(0);

    // Same-origin navigation should keep session ARMED
    await appPage.click('[data-testid="link-same-origin"]');
    await expect(appPage.locator("h1")).toHaveText("Same Origin Page");
    await appPage.click('[data-testid="btn-next"]');
    await appPage.waitForTimeout(1300);

    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(200);
  });
});
