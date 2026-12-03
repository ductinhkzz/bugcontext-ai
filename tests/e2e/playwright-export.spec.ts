import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";
import { startBugAppServers, type BugAppServerHandle } from "../fixtures/bug-app/server";
import {
  launchExtensionContext,
  openSidePanelPage,
  REPO_ROOT,
  triggerExtensionAction,
  waitForCaptureHooksReady,
  type ExtensionContextHandle,
} from "./e2e-helpers";

const execFileAsync = promisify(execFile);

test.describe("E2E M2/M3 Playwright Export (Split Menu, Preview Copy, tsc --noEmit & Live Execution)", () => {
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

  test("covers Action Dock btn-playwright-menu states, Escape focus restore, Preview btn-copy-playwright, and repro.spec.ts compile & execution", async () => {
    const appPage = await ext.context.newPage();
    await appPage.goto(server.primaryUrl, { waitUntil: "domcontentloaded" });

    const panelPage = await openSidePanelPage(ext, { width: 360, height: 640 });
    await triggerExtensionAction(ext, "127.0.0.1");
    await expect(panelPage.getByTestId("status-strip")).toHaveAttribute(
      "data-state-id",
      /^(S2|S3)$/,
    );
    await waitForCaptureHooksReady(appPage);
    await appPage.waitForTimeout(200);

    // 1. Open Action Dock Playwright split menu while disabled & 0 steps -> verify disabled reason & Escape focus restore
    const menuTrigger = panelPage.getByTestId("btn-playwright-menu");
    await menuTrigger.click();
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "true");
    await expect(panelPage.getByTestId("menu-toggle-playwright")).toHaveAttribute(
      "aria-checked",
      "false",
    );
    const menuCopyBtn = panelPage.getByTestId("menu-copy-playwright");
    await expect(menuCopyBtn).toHaveAttribute("aria-disabled", "true");
    await expect(menuCopyBtn).toContainText("Enable Playwright export above to copy.");

    await panelPage.keyboard.press("Escape");
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
    const focusedTestId = await panelPage.evaluate(
      () => document.activeElement?.getAttribute("data-testid") ?? null,
    );
    expect(focusedTestId).toBe("btn-playwright-menu");

    // 2. Enable Playwright export via split menu while still 0 steps -> verify 0-steps disabled reason
    await menuTrigger.click();
    await panelPage.getByTestId("menu-toggle-playwright").click();
    await expect(panelPage.getByTestId("menu-toggle-playwright")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(menuCopyBtn).toHaveAttribute("aria-disabled", "true");
    await expect(menuCopyBtn).toContainText("Record at least 1 step to copy.");
    await panelPage.keyboard.press("Escape");
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");

    // 3. Record password (excluded), coupon input (replaced with <value>), and 500 checkout click
    await appPage.fill('[data-testid="input-password"]', "SuperSecretPass!42");
    await appPage.fill('[data-testid="input-coupon"]', "SAVE20");
    await appPage.click('[data-testid="btn-checkout"]');
    await expect(panelPage.getByTestId("counter-steps")).toContainText(/[1-9]/, { timeout: 5000 });
    await expect(panelPage.getByTestId("counter-network")).toContainText("1", { timeout: 5000 });

    // 4. Copy Playwright .spec.ts via Action Dock split menu -> closes menu & restores focus
    await menuTrigger.click();
    await expect(menuCopyBtn).toHaveAttribute("aria-disabled", "false");
    await menuCopyBtn.click();
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
    const focusedAfterCopy = await panelPage.evaluate(
      () => document.activeElement?.getAttribute("data-testid") ?? null,
    );
    expect(focusedAfterCopy).toBe("btn-playwright-menu");

    await expect(panelPage.getByTestId("toast")).toContainText("Playwright test copied");
    const copiedFromDock = await panelPage.evaluate(() => navigator.clipboard.readText());
    expect(copiedFromDock).toContain('import { test, expect } from "@playwright/test";');
    expect(copiedFromDock).not.toContain("SuperSecretPass!42");
    expect(copiedFromDock).not.toContain("SAVE20");

    // 5. Verify Preview tab btn-copy-playwright also copies the spec cleanly
    await panelPage.getByTestId("tab-preview").click();
    const previewCopyBtn = panelPage.getByTestId("btn-copy-playwright");
    await expect(previewCopyBtn).toBeEnabled();
    await panelPage.evaluate(() => navigator.clipboard.writeText(""));
    await previewCopyBtn.click();
    await expect
      .poll(() => panelPage.evaluate(() => navigator.clipboard.readText()))
      .toContain('import { test, expect } from "@playwright/test";');

    // 6. Export .zip and extract repro.spec.ts + bug-prompt.md
    const downloadPromise = panelPage.waitForEvent("download");
    await panelPage.getByTestId("btn-export-zip").click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();

    const entries = unzipSync(new Uint8Array(readFileSync(downloadPath!)));
    const specBytes = entries["repro.spec.ts"];
    const promptBytes = entries["bug-prompt.md"];
    expect(specBytes).toBeDefined();
    expect(promptBytes).toBeDefined();

    const specText = new TextDecoder().decode(specBytes!);
    const promptText = new TextDecoder().decode(promptBytes!);

    // Prompt must never inline the Playwright spec
    expect(promptText).not.toContain('import { test, expect } from "@playwright/test"');

    // Generated spec uses placeholders and leaks zero secrets/values
    expect(specText).toContain('import { test, expect } from "@playwright/test";');
    expect(specText).toContain('fill("<value>")');
    expect(specText).toContain("// Observed: POST");
    expect(specText).not.toContain("SuperSecretPass!42");
    expect(specText).not.toContain("SAVE20");
    expect(specText).not.toContain("sk_live_51BugContextFixtureSecretKey1234");
    expect(specText).not.toContain("secret_fixture_client_12345");

    // Compile generated repro.spec.ts with tsc --noEmit and execute against live bug-app server
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "bugcontext-gen-spec-"));
    try {
      symlinkSync(path.join(REPO_ROOT, "node_modules"), path.join(tmpDir, "node_modules"), "dir");
      writeFileSync(path.join(tmpDir, "repro.spec.ts"), specText, "utf8");
      writeFileSync(
        path.join(tmpDir, "tsconfig.json"),
        JSON.stringify(
          {
            compilerOptions: {
              target: "ES2022",
              module: "ESNext",
              moduleResolution: "Bundler",
              strict: true,
              noImplicitAny: true,
              skipLibCheck: true,
              noEmit: true,
            },
            include: ["repro.spec.ts"],
          },
          null,
          2,
        ),
        "utf8",
      );

      await execFileAsync(
        path.join(REPO_ROOT, "node_modules/.bin/tsc"),
        ["--noEmit", "-p", tmpDir],
        { cwd: tmpDir },
      );

      try {
        await execFileAsync(
          path.join(REPO_ROOT, "node_modules/.bin/playwright"),
          ["test", "-c", path.join(REPO_ROOT, "tests/e2e/generated-spec.config.ts")],
          {
            cwd: REPO_ROOT,
            env: {
              ...process.env,
              BUGCONTEXT_GENERATED_SPEC_DIR: tmpDir,
            },
            encoding: "utf8",
          },
        );
      } catch (err) {
        const execErr = err as { stdout?: string; stderr?: string; message?: string };
        throw new Error(
          `Generated spec failed:\nSPEC:\n${specText}\nSTDOUT:\n${execErr.stdout ?? ""}\nSTDERR:\n${execErr.stderr ?? ""}`,
        );
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
