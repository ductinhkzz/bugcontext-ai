import { expect, test } from "@playwright/test";
import type { CaptureSession } from "@/contracts";
import { startBugAppServers, type BugAppServerHandle } from "../fixtures/bug-app/server";
import {
  findActiveNormalTabId,
  launchExtensionContext,
  openSidePanelPage,
  triggerExtensionAction,
  type ExtensionContextHandle,
} from "./e2e-helpers";

test.describe("E2E Panel UX, Hitboxes, and Zero-CLS", () => {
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

  test("keeps footer above fold with >=48x48 controls at 320x560, zero ad containers, and CLS === 0 across 100 streamed events", async () => {
    const appPage = await ext.context.newPage();
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext, { width: 320, height: 560 });
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );

    // Zero ad containers inside extension UI
    await expect(panelPage.locator('[data-ad-container="zero-cls"]')).toHaveCount(0);

    // Check 320x560 above-the-fold footer & >=48x48 hitboxes
    const layoutMetrics = await panelPage.evaluate(() => {
      const ids = [
        "btn-pick",
        "btn-screenshot",
        "btn-copy-prompt",
        "btn-export-zip",
        "chip-include-screenshot",
        "tab-steps",
        "tab-network",
        "tab-console",
        "tab-preview",
      ];
      const boxes = ids.map((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        const rect = el?.getBoundingClientRect();
        return {
          id,
          width: rect?.width ?? 0,
          height: rect?.height ?? 0,
          bottom: rect?.bottom ?? 9999,
        };
      });
      const headerButtons = Array.from(
        document.querySelectorAll('[data-testid="panel-header"] button'),
      ).map((btn) => {
        const rect = btn.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      });
      const privacyLink = document
        .querySelector('[data-testid="trust-bar"] a')
        ?.getBoundingClientRect();
      return {
        boxes,
        headerButtons,
        privacyLink: privacyLink
          ? { width: privacyLink.width, height: privacyLink.height }
          : { width: 0, height: 0 },
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });

    expect(layoutMetrics.scrollWidth).toBeLessThanOrEqual(layoutMetrics.clientWidth);
    for (const box of layoutMetrics.boxes) {
      expect(box.width, `${box.id} width`).toBeGreaterThanOrEqual(48);
      expect(box.height, `${box.id} height`).toBeGreaterThanOrEqual(48);
      expect(box.bottom, `${box.id} bottom <= 560`).toBeLessThanOrEqual(560);
    }
    for (const hb of layoutMetrics.headerButtons) {
      expect(hb.width).toBeGreaterThanOrEqual(48);
      expect(hb.height).toBeGreaterThanOrEqual(48);
    }
    expect(layoutMetrics.privacyLink.width).toBeGreaterThanOrEqual(48);
    expect(layoutMetrics.privacyLink.height).toBeGreaterThanOrEqual(48);

    // Install LayoutShift observer inside panel and stream 100 synthetic steps
    await panelPage.evaluate(() => {
      const w = window as unknown as { __bcCls?: number };
      w.__bcCls = 0;
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
          if (!shift.hadRecentInput) {
            w.__bcCls = (w.__bcCls ?? 0) + (shift.value ?? 0);
          }
        }
      });
      obs.observe({ type: "layout-shift", buffered: false });
    });

    await ext.serviceWorker.evaluate(async (tabId) => {
      const key = `session:${tabId}`;
      const raw = await chrome.storage.session.get(key);
      const session = raw[key] as CaptureSession | undefined;
      if (!session) throw new Error("Missing session");

      for (let batchIdx = 0; batchIdx < 10; batchIdx += 1) {
        const currentRaw = await chrome.storage.session.get(key);
        const current = (currentRaw[key] as CaptureSession | undefined) ?? session;
        const added = Array.from({ length: 10 }, (_, i) => {
          const seq = current.nextSeq + i;
          return {
            seq,
            at: Date.now() + i,
            kind: "click" as const,
            target: {
              primary: `[data-testid="step-${seq}"]`,
              fallbacks: [],
              tag: "button",
              accessibleName: `Step ${seq}`,
            },
            repeatCount: 1,
          };
        });
        await chrome.storage.session.set({
          [key]: {
            ...current,
            nextSeq: current.nextSeq + 10,
            lastActivityAt: Date.now(),
            steps: [...current.steps, ...added],
            health: {
              ...current.health,
              eventsCaptured: current.health.eventsCaptured + 10,
            },
          },
        });
      }
    }, appTabId);

    await expect(panelPage.getByTestId("tab-steps")).toContainText("100", { timeout: 5000 });

    const totalCls = await panelPage.evaluate(() => {
      const w = window as unknown as { __bcCls?: number };
      return w.__bcCls ?? 0;
    });
    expect(totalCls).toBe(0);
  });
});
