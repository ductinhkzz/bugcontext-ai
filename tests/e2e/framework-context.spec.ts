import { expect, test, type Page } from "@playwright/test";
import type { FrameworkContext } from "@/contracts";
import {
  startFrameworkFixtureServer,
  type FrameworkServerHandle,
} from "../fixtures/frameworks/server";
import {
  findActiveNormalTabId,
  launchExtensionContext,
  openSidePanelPage,
  triggerExtensionAction,
  waitForCaptureHooksReady,
  type ExtensionContextHandle,
} from "./e2e-helpers";

async function probeElementViaPicker(args: {
  readonly ext: ExtensionContextHandle;
  readonly appPage: Page;
  readonly panelPage: Page;
  readonly appTabId: number;
  readonly targetSelector: string;
}): Promise<FrameworkContext> {
  const { ext, appPage, panelPage, appTabId, targetSelector } = args;

  await ext.serviceWorker.evaluate(async (tabId) => {
    await chrome.storage.session.remove(`framework:${tabId}`);
  }, appTabId);

  await panelPage.getByTestId("btn-pick").click();
  await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", "S4");

  await appPage.bringToFront();
  const target = appPage.locator(targetSelector);
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  if (!box) {
    throw new Error(`Missing boundingBox for ${targetSelector}`);
  }
  await appPage.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await appPage.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
    "data-state-id",
    /^(S2|S3)$/,
    { timeout: 5000 },
  );

  let fw: FrameworkContext | null = null;
  await expect
    .poll(async () => {
      fw = await ext.serviceWorker.evaluate(async (tabId) => {
        const raw = await chrome.storage.session.get(`framework:${tabId}`);
        return (raw[`framework:${tabId}`] as FrameworkContext | undefined) ?? null;
      }, appTabId);
      return fw !== null;
    })
    .toBe(true);

  if (!fw) {
    throw new Error("Expected framework context in session storage");
  }
  return fw;
}

test.describe("E2E M2 Framework Context Probe (React 19, Vue 3, Next.js dev & prod)", () => {
  let server: FrameworkServerHandle;
  let ext: ExtensionContextHandle;

  test.beforeEach(async () => {
    server = await startFrameworkFixtureServer();
    ext = await launchExtensionContext();
  });

  test.afterEach(async () => {
    if (ext) await ext.close();
    if (server) await server.close();
  });

  test("extracts dev component chains & state keys only, degrades cleanly on prod builds, and never leaks prop/state values", async () => {
    const appPage = await ext.context.newPage();
    let pageErrors = 0;
    appPage.on("pageerror", () => {
      pageErrors += 1;
    });

    await appPage.goto(`${server.baseUrl}/react-dev`, { waitUntil: "domcontentloaded" });
    await appPage.waitForSelector('[data-testid="btn-framework-react"]');
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext, { width: 400, height: 700 });
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(200);

    // 1. React 19 dev
    const reactDev = await probeElementViaPicker({
      ext,
      appPage,
      panelPage,
      appTabId,
      targetSelector: '[data-testid="btn-framework-react"]',
    });
    expect(reactDev.status).toBe("detected");
    expect(reactDev.framework).toBe("react");
    expect(reactDev.componentChain).toContain("CouponApplyButton");
    expect(reactDev.componentChain).toContain("CheckoutPanel");
    expect(reactDev.stateKeys).toContain("couponCode");
    expect(JSON.stringify(reactDev)).not.toContain("SENTINEL_REACT_SECRET_999");

    await panelPage.getByTestId("tab-preview").click();
    await expect(panelPage.getByTestId("framework-badge")).toContainText("CouponApplyButton");
    await expect(panelPage.getByTestId("framework-badge")).toContainText("couponCode");

    // 2. React 19 prod -> degrades silently to unknown
    await appPage.goto(`${server.baseUrl}/react-prod`, { waitUntil: "domcontentloaded" });
    await appPage.waitForSelector('[data-testid="btn-framework-react"]');
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(150);

    const reactProd = await probeElementViaPicker({
      ext,
      appPage,
      panelPage,
      appTabId,
      targetSelector: '[data-testid="btn-framework-react"]',
    });
    expect(reactProd.status).toBe("unknown");
    expect(reactProd.framework).toBe("unknown");
    expect(reactProd.componentChain).toEqual([]);
    expect(JSON.stringify(reactProd)).not.toContain("SENTINEL_REACT_SECRET_999");

    // 3. Vue 3.5 dev
    await appPage.goto(`${server.baseUrl}/vue3-dev`, { waitUntil: "domcontentloaded" });
    await appPage.waitForSelector('[data-testid="btn-framework-vue"]');
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(150);

    const vueDev = await probeElementViaPicker({
      ext,
      appPage,
      panelPage,
      appTabId,
      targetSelector: '[data-testid="btn-framework-vue"]',
    });
    expect(vueDev.status).toBe("detected");
    expect(vueDev.framework).toBe("vue");
    expect(vueDev.componentChain).toContain("PayTrigger");
    expect(vueDev.componentChain).toContain("OrderSummary");
    expect(vueDev.stateKeys).toContain("amount");
    expect(JSON.stringify(vueDev)).not.toContain("SENTINEL_VUE_SECRET_777");

    // 4. Vue 3.5 prod -> degrades cleanly
    await appPage.goto(`${server.baseUrl}/vue3-prod`, { waitUntil: "domcontentloaded" });
    await appPage.waitForSelector('[data-testid="btn-framework-vue-prod"]');
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(150);

    const vueProd = await probeElementViaPicker({
      ext,
      appPage,
      panelPage,
      appTabId,
      targetSelector: '[data-testid="btn-framework-vue-prod"]',
    });
    expect(vueProd.status).toBe("unknown");
    expect(vueProd.framework).toBe("unknown");
    expect(vueProd.componentChain).toEqual([]);

    // 5. Next.js dev
    await appPage.goto(`${server.baseUrl}/next-dev`, { waitUntil: "domcontentloaded" });
    await appPage.waitForSelector('[data-testid="btn-framework-next"]');
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(150);

    const nextDev = await probeElementViaPicker({
      ext,
      appPage,
      panelPage,
      appTabId,
      targetSelector: '[data-testid="btn-framework-next"]',
    });
    expect(nextDev.status).toBe("detected");
    expect(nextDev.framework).toBe("react");
    expect(nextDev.nextjs?.router).toBe("pages");
    expect(nextDev.nextjs?.route).toBe("/checkout/[orderId]");
    expect(nextDev.componentChain).toContain("CheckoutActionButton");
    expect(JSON.stringify(nextDev)).not.toContain("SENTINEL_NEXT_SECRET_555");

    // 6. Next.js prod -> degrades silently to unknown componentChain while keeping safe route pattern
    await appPage.goto(`${server.baseUrl}/next-prod`, { waitUntil: "domcontentloaded" });
    await appPage.waitForSelector('[data-testid="btn-framework-next-prod"]');
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(150);

    const nextProd = await probeElementViaPicker({
      ext,
      appPage,
      panelPage,
      appTabId,
      targetSelector: '[data-testid="btn-framework-next-prod"]',
    });
    expect(nextProd.status).toBe("unknown");
    expect(nextProd.framework).toBe("unknown");
    expect(nextProd.nextjs?.route).toBe("/checkout/[orderId]");
    expect(nextProd.componentChain).toEqual([]);
    expect(JSON.stringify(nextProd)).not.toContain("SENTINEL_NEXT_SECRET_555");

    expect(pageErrors).toBe(0);
  });
});
