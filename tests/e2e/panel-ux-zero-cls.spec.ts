import { expect, test, type Page } from "@playwright/test";
import type { CaptureSession } from "@/contracts";
import { startBugAppServers, type BugAppServerHandle } from "../fixtures/bug-app/server";
import {
  findActiveNormalTabId,
  launchExtensionContext,
  openSidePanelPage,
  triggerExtensionAction,
  type ExtensionContextHandle,
} from "./e2e-helpers";

async function assertSingleStatusStrip(page: Page, expectedStatePattern: RegExp): Promise<void> {
  const result = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('[data-testid="status-strip"]'));
    return {
      count: els.length,
      stateId: els[0]?.getAttribute("data-state-id") ?? null,
    };
  });
  expect(result.count, "exactly one status-strip element must exist").toBe(1);
  expect(result.stateId ?? "").toMatch(expectedStatePattern);
}

async function installClsObserver(page: Page): Promise<void> {
  await page.evaluate(() => {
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
    obs.observe({ type: "layout-shift", buffered: true });
  });
}

async function readClsTotal(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as { __bcCls?: number };
    return w.__bcCls ?? 0;
  });
}

async function assertGeometryAndHitboxes(
  page: Page,
  viewport: { readonly width: number; readonly height: number },
): Promise<void> {
  const metrics = await page.evaluate(() => {
    const dockIds = [
      "btn-pick",
      "btn-screenshot",
      "btn-export-zip",
      "btn-copy-prompt",
      "btn-playwright-menu",
    ];
    const compactIds = [
      "tab-steps",
      "tab-network",
      "tab-console",
      "tab-preview",
      "chip-include-screenshot",
    ];

    const measure = (id: string) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      const rect = el?.getBoundingClientRect();
      return {
        id,
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
        bottom: rect?.bottom ?? 9999,
      };
    };

    const headerEl = document.querySelector('[data-testid="panel-header"]');
    const tablistEl = document.querySelector('[role="tablist"]');
    const utilityEl = document.querySelector('[data-testid="trust-bar"]')?.parentElement ?? null;
    const dockEl = document.querySelector('[data-testid="btn-copy-prompt"]')?.parentElement ?? null;
    const footerEl = dockEl?.parentElement ?? null;

    const headerButtons = Array.from(
      document.querySelectorAll('[data-testid="panel-header"] button'),
    ).map((btn) => {
      const rect = btn.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });

    return {
      dockBoxes: dockIds.map(measure),
      compactBoxes: compactIds.map(measure),
      headerButtons,
      chromeHeights: {
        header: headerEl?.getBoundingClientRect().height ?? 0,
        tablist: tablistEl?.getBoundingClientRect().height ?? 0,
        utility: utilityEl?.getBoundingClientRect().height ?? 0,
        dock: dockEl?.getBoundingClientRect().height ?? 0,
      },
      footerBottom: footerEl?.getBoundingClientRect().bottom ?? 9999,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
  expect(metrics.footerBottom).toBeLessThanOrEqual(viewport.height);
  expect(metrics.chromeHeights.header).toBe(48);
  expect(metrics.chromeHeights.tablist).toBe(40);
  expect(metrics.chromeHeights.utility).toBe(40);
  expect(metrics.chromeHeights.dock).toBe(56);
  const nominalChrome =
    metrics.chromeHeights.header +
    metrics.chromeHeights.tablist +
    metrics.chromeHeights.utility +
    metrics.chromeHeights.dock;
  expect(nominalChrome).toBe(184);

  for (const box of metrics.dockBoxes) {
    expect(box.width, `${box.id} width >= 36`).toBeGreaterThanOrEqual(36);
    expect(box.height, `${box.id} height >= 44`).toBeGreaterThanOrEqual(44);
    expect(box.bottom, `${box.id} bottom <= ${viewport.height}`).toBeLessThanOrEqual(
      viewport.height,
    );
  }
  for (const box of metrics.compactBoxes) {
    expect(box.width, `${box.id} width >= 36`).toBeGreaterThanOrEqual(36);
    expect(box.height, `${box.id} height >= 36`).toBeGreaterThanOrEqual(36);
  }
  for (const hb of metrics.headerButtons) {
    expect(hb.width, "header button width >= 36").toBeGreaterThanOrEqual(36);
    expect(hb.height, "header button height >= 36").toBeGreaterThanOrEqual(36);
  }
}

test.describe("E2E M3 Panel UX, Geometry, Tonal Contrast, Fonts, and Zero-CLS", () => {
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

  test("360x640 primary: 184px chrome, dark tonal contrast >= 4.5:1, local fonts, single status-strip, hitboxes, and CLS === 0", async () => {
    const appPage = await ext.context.newPage();
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext, { width: 360, height: 640 });
    const externalRequests: string[] = [];
    panelPage.on("request", (req) => {
      const url = req.url();
      if (url.startsWith("http://") || url.startsWith("https://")) {
        externalRequests.push(url);
      }
    });

    await installClsObserver(panelPage);

    // S0 single status-strip + idle-instructions + zero ad/retired elements
    await assertSingleStatusStrip(panelPage, /^S0$/);
    await expect(panelPage.locator('[data-ad-container="zero-cls"]')).toHaveCount(0);
    await expect(panelPage.locator('[data-testid="idle-instructions"]')).toHaveCount(1);
    await expect(panelPage.locator('[data-testid="unified-empty-state"]')).toHaveCount(0);
    await expect(panelPage.locator('[data-testid="coach-card"]')).toHaveCount(0);
    await expect(panelPage.locator('[data-testid="empty-state-card"]')).toHaveCount(0);
    await expect(panelPage.locator('[data-testid="counter-tiles"]')).toHaveCount(0);

    // Geometry & hitboxes at 360x640
    await assertGeometryAndHitboxes(panelPage, { width: 360, height: 640 });

    // Local /fonts/*.woff2 loaded with zero external network requests
    const fontCheck = await panelPage.evaluate(async () => {
      await document.fonts.ready;
      const families = Array.from(document.fonts).map((f) => ({
        family: f.family.replace(/["']/g, ""),
        status: f.status,
      }));
      const [interRes, monoRes] = await Promise.all([
        fetch("/fonts/inter-latin.woff2"),
        fetch("/fonts/jetbrains-mono-latin.woff2"),
      ]);
      return {
        families,
        interOk: interRes.ok && interRes.type === "basic",
        monoOk: monoRes.ok && monoRes.type === "basic",
      };
    });
    expect(externalRequests).toEqual([]);
    expect(fontCheck.interOk).toBe(true);
    expect(fontCheck.monoOk).toBe(true);
    expect(fontCheck.families.some((f) => f.family === "Inter" && f.status === "loaded")).toBe(
      true,
    );
    expect(
      fontCheck.families.some((f) => f.family === "JetBrains Mono" && f.status === "loaded"),
    ).toBe(true);

    // Dark tonal RGB surfaces (#0B0F17 / #121824 / #1A2233) & WCAG AA >= 4.5:1 contrast
    const tonalCheck = await panelPage.evaluate(() => {
      const parseRgb = (css: string): [number, number, number] => {
        const match = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (!match) throw new Error(`Unparseable color: ${css}`);
        return [Number(match[1]), Number(match[2]), Number(match[3])];
      };
      const luminance = ([r, g, b]: [number, number, number]): number => {
        const toLinear = (c: number) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
      };
      const contrast = (fg: string, bg: string): number => {
        const l1 = luminance(parseRgb(fg));
        const l2 = luminance(parseRgb(bg));
        const lighter = Math.max(l1, l2);
        const darker = Math.min(l1, l2);
        return (lighter + 0.05) / (darker + 0.05);
      };

      const themeAttr = document.documentElement.getAttribute("data-theme");
      const bodyStyle = getComputedStyle(document.body);
      const headerStyle = getComputedStyle(document.querySelector('[data-testid="panel-header"]')!);
      const activeTabStyle = getComputedStyle(document.querySelector('[data-testid="tab-steps"]')!);
      const mutedEl = document.querySelector('[data-testid="trust-bar"]')!;
      const mutedStyle = getComputedStyle(mutedEl);

      return {
        themeAttr,
        bodyBg: bodyStyle.backgroundColor,
        headerBg: headerStyle.backgroundColor,
        activeTabBg: activeTabStyle.backgroundColor,
        textOnBgContrast: contrast(bodyStyle.color, bodyStyle.backgroundColor),
        textOnSurfaceContrast: contrast(headerStyle.color, headerStyle.backgroundColor),
        textOnInteractiveContrast: contrast(activeTabStyle.color, activeTabStyle.backgroundColor),
        mutedOnSurfaceContrast: contrast(mutedStyle.color, headerStyle.backgroundColor),
      };
    });

    expect(tonalCheck.themeAttr).toBe("dark");
    expect(tonalCheck.bodyBg).toBe("rgb(11, 15, 23)");
    expect(tonalCheck.headerBg).toBe("rgb(18, 24, 36)");
    expect(tonalCheck.activeTabBg).toBe("rgb(26, 34, 51)");
    expect(tonalCheck.textOnBgContrast).toBeGreaterThanOrEqual(4.5);
    expect(tonalCheck.textOnSurfaceContrast).toBeGreaterThanOrEqual(4.5);
    expect(tonalCheck.textOnInteractiveContrast).toBeGreaterThanOrEqual(4.5);
    expect(tonalCheck.mutedOnSurfaceContrast).toBeGreaterThanOrEqual(4.5);

    // Sheet >= 48x48 hitboxes in SettingsSheet (including Privacy & About links)
    await panelPage.locator('button[aria-label="Open settings"]').click();
    const sheetBoxes = await panelPage.evaluate(() => {
      const sheet = document.querySelector('[data-testid="settings-sheet"]');
      if (!sheet) return [];
      return Array.from(sheet.querySelectorAll("button, a")).map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          label: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "control",
          width: rect.width,
          height: rect.height,
        };
      });
    });
    expect(sheetBoxes.length).toBeGreaterThan(0);
    for (const sb of sheetBoxes) {
      expect(sb.width, `settings ${sb.label} width >= 48`).toBeGreaterThanOrEqual(48);
      expect(sb.height, `settings ${sb.label} height >= 48`).toBeGreaterThanOrEqual(48);
    }
    await panelPage.locator('button[aria-label="Close settings"]').click();

    // Arm tab -> S2/S3 single status-strip + unified-empty-state
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
      { timeout: 5000 },
    );
    await assertSingleStatusStrip(panelPage, /^(S2|S3)$/);
    await expect(panelPage.locator('[data-testid="unified-empty-state"]')).toHaveCount(1);

    // S4 picking -> single status-strip -> cancel via Escape
    await panelPage.getByTestId("btn-pick").click();
    await assertSingleStatusStrip(panelPage, /^S4$/);
    await appPage.bringToFront();
    await appPage.keyboard.press("Escape");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
      { timeout: 5000 },
    );
    await assertSingleStatusStrip(panelPage, /^(S2|S3)$/);

    // Stream 100 synthetic steps + redaction-count ticks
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
              redactionsByClass: {
                ...current.health.redactionsByClass,
                bearer: (batchIdx + 1) * 2,
              },
            },
          },
        });
      }
    }, appTabId);

    await expect(panelPage.getByTestId("counter-steps")).toContainText("100", { timeout: 5000 });
    await expect(panelPage.getByTestId("redaction-count")).toContainText("20", { timeout: 5000 });

    // Copy AI Prompt -> "Copied!" with 0px width delta
    const copyBtn = panelPage.getByTestId("btn-copy-prompt");
    const copyBoxBefore = await copyBtn.boundingBox();
    expect(copyBoxBefore).not.toBeNull();
    await copyBtn.click();
    await expect(copyBtn.getByText("Copied!")).toBeVisible({ timeout: 5000 });
    const copyBoxAfter = await copyBtn.boundingBox();
    expect(copyBoxAfter).not.toBeNull();
    expect(Math.abs((copyBoxAfter?.width ?? 0) - (copyBoxBefore?.width ?? 0))).toBe(0);

    // Screenshot -> Annotate (S18) -> >=48x48 annotator toolbar -> Done -> Export
    await panelPage.getByTestId("btn-screenshot").click();
    await expect(panelPage.getByTestId("tab-preview")).toHaveAttribute("aria-selected", "true", {
      timeout: 8000,
    });
    await panelPage.getByTestId("btn-annotate").click();
    await expect(panelPage.getByTestId("annotator-toolbar")).toBeVisible({ timeout: 5000 });
    await assertSingleStatusStrip(panelPage, /^S18$/);

    const annotatorBoxes = await panelPage.evaluate(() => {
      const toolbar = document.querySelector('[data-testid="annotator-toolbar"]');
      if (!toolbar) return [];
      return Array.from(toolbar.querySelectorAll("button")).map((btn) => {
        const rect = btn.getBoundingClientRect();
        return {
          id: btn.getAttribute("data-testid") ?? "tool",
          width: rect.width,
          height: rect.height,
        };
      });
    });
    expect(annotatorBoxes.length).toBeGreaterThan(0);
    for (const ab of annotatorBoxes) {
      expect(ab.width, `annotator ${ab.id} width >= 48`).toBeGreaterThanOrEqual(48);
      expect(ab.height, `annotator ${ab.id} height >= 48`).toBeGreaterThanOrEqual(48);
    }

    await panelPage.getByTestId("tool-done").click();
    await assertSingleStatusStrip(panelPage, /^(S2|S3)$/);

    const downloadPromise = panelPage.waitForEvent("download");
    await panelPage.getByTestId("btn-export-zip").click();
    await downloadPromise;

    // CLS === 0 across font preload, 0->100 events, redaction ticks, Copy morph, and annotate->copy->export
    expect(await readClsTotal(panelPage)).toBe(0);

    // S11 cross-origin navigation single status-strip
    await appPage.goto(server.crossOriginUrl, { waitUntil: "domcontentloaded" });
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", /^S11$/, {
      timeout: 5000,
    });
    await assertSingleStatusStrip(panelPage, /^S11$/);

    // S12 restricted page single status-strip
    const restrictedPage = await ext.context.newPage();
    await restrictedPage.goto("chrome://version", { waitUntil: "domcontentloaded" });
    await triggerExtensionAction(ext, "chrome://version");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute("data-state-id", /^S12$/, {
      timeout: 5000,
    });
    await assertSingleStatusStrip(panelPage, /^S12$/);
  });

  test("320x560 narrow floor: 184px chrome, no horizontal overflow, >=44px dock / >=36px compact hitboxes, and CLS === 0", async () => {
    const appPage = await ext.context.newPage();
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });
    const appTabId = await findActiveNormalTabId(ext);

    const panelPage = await openSidePanelPage(ext, { width: 320, height: 560 });
    await installClsObserver(panelPage);

    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
      { timeout: 5000 },
    );
    await assertSingleStatusStrip(panelPage, /^(S2|S3)$/);
    await expect(panelPage.locator('[data-ad-container="zero-cls"]')).toHaveCount(0);

    await assertGeometryAndHitboxes(panelPage, { width: 320, height: 560 });

    // Stream 100 steps and verify CLS === 0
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

    await expect(panelPage.getByTestId("counter-steps")).toContainText("100", { timeout: 5000 });
    expect(await readClsTotal(panelPage)).toBe(0);
  });

  test("S19 annotator-degraded renders single contextual status-strip when lazy annotator fails to load", async () => {
    const appPage = await ext.context.newPage();
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });

    await ext.context.route("**/assets/annotator-*.js", (route) => route.abort());
    const panelPage = await openSidePanelPage(ext, { width: 360, height: 640 });

    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
      { timeout: 5000 },
    );
    await assertSingleStatusStrip(panelPage, /^(S2|S3)$/);

    await panelPage.getByTestId("btn-screenshot").click();
    await expect(panelPage.getByTestId("tab-preview")).toHaveAttribute("aria-selected", "true", {
      timeout: 8000,
    });
    await panelPage.getByTestId("btn-annotate").click();
    await expect(panelPage.getByTestId("annotator-degraded")).toBeVisible({ timeout: 5000 });
    await assertSingleStatusStrip(panelPage, /^S19$/);
  });
});
