import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type BrowserContext } from "playwright";

const REPO_ROOT = path.resolve(import.meta.dir, "../..");
const DIST_DIR = path.join(REPO_ROOT, "dist");
const SPIKE_DOC_PATH = path.resolve(REPO_ROOT, "../docs/spikes/spike-s3.md");

function resolveChromiumExecutable(): string | undefined {
  if (process.env["PW_CHROMIUM_EXECUTABLE_PATH"]) {
    return process.env["PW_CHROMIUM_EXECUTABLE_PATH"];
  }
  const defaultPath = chromium.executablePath();
  if (existsSync(defaultPath)) {
    return defaultPath;
  }
  const cacheDir = path.join(os.homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(cacheDir)) {
    return undefined;
  }
  const dirs = readdirSync(cacheDir)
    .filter((d) => d.startsWith("chromium-"))
    .sort()
    .reverse();
  for (const dir of dirs) {
    const candidate = path.join(
      cacheDir,
      dir,
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    );
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

describe("Spike S3: Re-injection Timing on Same-Origin Reload", () => {
  let userDataDir = "";
  let context: BrowserContext | null = null;
  let server: ReturnType<typeof Bun.serve> | null = null;
  let baseUrl = "";

  beforeAll(() => {
    server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/api/boot-fail") {
          return new Response(JSON.stringify({ error: "Boot failed" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
        if (url.pathname === "/app.js") {
          return new Response(
            `setTimeout(() => {
  console.error("First-effect module error on reload");
  fetch("/api/boot-fail").catch(() => undefined);
}, 120);`,
            { headers: { "content-type": "application/javascript; charset=utf-8" } },
          );
        }
        return new Response(
          `<!doctype html>
<html>
  <head><title>Spike S3 Reload</title></head>
  <body>
    <h1>Spike S3</h1>
    <script type="module" src="/app.js"></script>
  </body>
</html>`,
          { headers: { "content-type": "text/html; charset=utf-8" } },
        );
      },
    });
    baseUrl = `http://127.0.0.1:${server.port}`;
  });

  afterAll(async () => {
    if (context) {
      await context.close();
      context = null;
    }
    if (server) {
      server.stop(true);
      server = null;
    }
    if (userDataDir) {
      rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test("measures tabs.onUpdated(loading) -> executeScript(injectImmediately: true) capture rate across 5 reloads", async () => {
    userDataDir = mkdtempSync(path.join(os.tmpdir(), "bugcontext-s3-"));
    const executablePath = resolveChromiumExecutable();
    context = await chromium.launchPersistentContext(userDataDir, {
      ...(executablePath ? { executablePath } : {}),
      headless: false,
      args: [
        "--headless=new",
        "--enable-unsafe-extension-debugging",
        `--disable-extensions-except=${DIST_DIR}`,
        `--load-extension=${DIST_DIR}`,
      ],
    });

    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent("serviceworker", { timeout: 10_000 });
    }
    const extId = sw.url().split("/")[2];
    const page = await context.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });

    const bCdp = await context.browser()!.newBrowserCDPSession();
    const { targetInfos } = await bCdp.send("Target.getTargets", {
      filter: [{ type: "tab" }],
    });
    const tabTarget = targetInfos.find((t) => t.type === "tab" && t.url.includes("127.0.0.1"));
    expect(tabTarget).toBeDefined();

    await bCdp.send("Extensions.triggerAction", {
      id: extId!,
      targetId: tabTarget!.targetId,
    });
    await page.waitForTimeout(1400);

    const trials = 5;
    let firstEffectCaptured = 0;
    let http500Captured = 0;

    for (let i = 0; i < trials; i++) {
      // Clear counts before reload by reading current counts
      const before = await sw.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const raw = await chrome.storage.session.get(`session:${tab!.id}`);
        const sess = raw[`session:${tab!.id}`] as
          | {
              consoleIssues?: Array<{ count: number; message: string }>;
              networkFailures?: Array<{ url: string; status: number }>;
            }
          | undefined;
        const errCount =
          sess?.consoleIssues?.find((c) => c.message.includes("First-effect"))?.count ?? 0;
        const netCount =
          sess?.networkFailures?.filter((n) => n.url.includes("/api/boot-fail") && n.status === 500)
            .length ?? 0;
        return { errCount, netCount };
      });

      await page.reload({ waitUntil: "networkidle" });
      await page.waitForTimeout(1500);

      const after = await sw.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const raw = await chrome.storage.session.get(`session:${tab!.id}`);
        const sess = raw[`session:${tab!.id}`] as
          | {
              consoleIssues?: Array<{ count: number; message: string }>;
              networkFailures?: Array<{ url: string; status: number }>;
            }
          | undefined;
        const errCount =
          sess?.consoleIssues?.find((c) => c.message.includes("First-effect"))?.count ?? 0;
        const netCount =
          sess?.networkFailures?.filter((n) => n.url.includes("/api/boot-fail") && n.status === 500)
            .length ?? 0;
        return { errCount, netCount };
      });

      if (after.errCount > before.errCount) {
        firstEffectCaptured += 1;
      }
      if (after.netCount > before.netCount) {
        http500Captured += 1;
      }
    }

    const firstEffectRate = Math.round((firstEffectCaptured / trials) * 100);
    const httpBackfillRate = Math.round((http500Captured / trials) * 100);

    expect(firstEffectRate).toBeGreaterThanOrEqual(80);
    expect(httpBackfillRate).toBe(100);

    mkdirSync(path.dirname(SPIKE_DOC_PATH), { recursive: true });
    writeFileSync(
      SPIKE_DOC_PATH,
      `# Spike S3 — Re-injection Timing on Same-Origin Reload

- **Date:** ${new Date().toISOString()}
- **Protocol:** \`chrome.tabs.onUpdated({ status: "loading" })\` -> \`chrome.scripting.executeScript({ injectImmediately: true })\` + \`performance.getEntriesByType("resource")\` backfill
- **Trials:** ${trials} consecutive same-origin reloads

## Measured Results

| Metric | Observed | Threshold | Status |
|---|---|---|---|
| First-effect \`console.error\` capture rate | ${firstEffectCaptured}/${trials} (${firstEffectRate}%) | ≥ 80% | PASS |
| Page-load HTTP 500 capture / backfill rate | ${http500Captured}/${trials} (${httpBackfillRate}%) | 100% | PASS |

## Decision

**PASS.** \`injectImmediately: true\` on \`tabs.onUpdated({ status: "loading" })\` combined with \`performance\` \`responseStatus >= 400\` backfill meets the M1 ≥ 80% first-effect and 100% HTTP ≥ 400 thresholds. Keep the UX hint in S2 empty state ("Click icon before reproducing / reload") and defer per-origin \`document_start\` registration to M2.
`,
      "utf8",
    );
  }, 35_000);
});
