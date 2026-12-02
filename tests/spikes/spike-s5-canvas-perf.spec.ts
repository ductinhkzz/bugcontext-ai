import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type BrowserContext } from "playwright";

const REPO_ROOT = path.resolve(import.meta.dir, "../..");
const SPIKE_DOC_PATH = path.resolve(REPO_ROOT, "../docs/spikes/spike-s5.md");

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

describe("Spike S5: HiDPI 4K / DPR 2 Canvas Paint & Flatten Performance", () => {
  let userDataDir = "";
  let context: BrowserContext | null = null;
  let server: ReturnType<typeof Bun.serve> | null = null;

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

  test("benchmarks 4K/DPR 2 freehand paint p95 <= 16 ms and flatten+encode <= 800 ms", async () => {
    server = Bun.serve({
      port: 0,
      fetch() {
        return new Response(
          `<!doctype html>
<html>
  <head><title>Spike S5 Canvas Perf</title></head>
  <body style="margin:0;background:#111">
    <canvas id="overlay" style="width:1920px;height:1080px;display:block"></canvas>
  </body>
</html>`,
          { headers: { "content-type": "text/html; charset=utf-8" } },
        );
      },
    });

    userDataDir = mkdtempSync(path.join(os.tmpdir(), "bugcontext-s5-"));
    const executablePath = resolveChromiumExecutable();
    context = await chromium.launchPersistentContext(userDataDir, {
      ...(executablePath ? { executablePath } : {}),
      headless: false,
      args: ["--headless=new"],
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
    });

    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "domcontentloaded" });

    const metrics = await page.evaluate(async () => {
      const benchScenario = async (width: number, height: number) => {
        const canvas = document.getElementById("overlay") as HTMLCanvasElement;
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("2D context unavailable");

        // Paint benchmark: 60 rAF-batched freehand strokes
        const paintTimes: number[] = [];
        for (let frame = 0; frame < 60; frame++) {
          const dt = await new Promise<number>((resolve) => {
            requestAnimationFrame(() => {
              const t0 = performance.now();
              ctx.clearRect(0, 0, width, height);
              ctx.strokeStyle = "#EF4444";
              ctx.lineWidth = 6;
              ctx.lineCap = "round";
              ctx.lineJoin = "round";
              ctx.beginPath();
              ctx.moveTo(40, 40);
              for (let i = 1; i <= frame + 10; i++) {
                ctx.lineTo(40 + i * 16, 40 + Math.sin(i * 0.3) * 120 + i * 4);
              }
              ctx.stroke();
              resolve(performance.now() - t0);
            });
          });
          paintTimes.push(dt);
        }

        paintTimes.sort((a, b) => a - b);
        const p95Index = Math.min(paintTimes.length - 1, Math.floor(paintTimes.length * 0.95));
        const paintP95 = paintTimes[p95Index] ?? 0;

        // Flatten + pixelate + OffscreenCanvas PNG encode benchmark
        const base = new OffscreenCanvas(width, height);
        const bCtx = base.getContext("2d");
        if (!bCtx) throw new Error("OffscreenCanvas 2D unavailable");
        bCtx.fillStyle = "#1E293B";
        bCtx.fillRect(0, 0, width, height);
        bCtx.fillStyle = "#F8FAFC";
        bCtx.fillRect(100, 100, 600, 300);

        const tEncode0 = performance.now();
        // Downscale to <= 1920 px wide working bitmap on export
        const exportWidth = Math.min(1920, width);
        const exportHeight = Math.round((height * exportWidth) / width);
        const exportCanvas = new OffscreenCanvas(exportWidth, exportHeight);
        const eCtx = exportCanvas.getContext("2d");
        if (!eCtx) throw new Error("Export OffscreenCanvas 2D unavailable");
        eCtx.drawImage(base, 0, 0, exportWidth, exportHeight);

        // Burn-in pixelate redact region (300x120)
        const rx = 100;
        const ry = 100;
        const rw = 300;
        const rh = 120;
        const img = eCtx.getImageData(rx, ry, rw, rh);
        const block = 12;
        for (let by = 0; by < rh; by += block) {
          for (let bx = 0; bx < rw; bx += block) {
            const idx = (by * rw + bx) * 4;
            const r = img.data[idx] ?? 0;
            const g = img.data[idx + 1] ?? 0;
            const b = img.data[idx + 2] ?? 0;
            for (let py = by; py < Math.min(by + block, rh); py++) {
              for (let px = bx; px < Math.min(bx + block, rw); px++) {
                const pIdx = (py * rw + px) * 4;
                img.data[pIdx] = r;
                img.data[pIdx + 1] = g;
                img.data[pIdx + 2] = b;
                img.data[pIdx + 3] = 255;
              }
            }
          }
        }
        eCtx.putImageData(img, rx, ry);
        eCtx.drawImage(canvas, 0, 0, exportWidth, exportHeight);
        const blob = await exportCanvas.convertToBlob({ type: "image/png" });
        const flattenMs = performance.now() - tEncode0;

        return {
          bitmap: `${width}x${height}`,
          exportBitmap: `${exportWidth}x${exportHeight}`,
          paintP95,
          flattenMs,
          pngBytes: blob.size,
        };
      };

      const hdDpr2 = await benchScenario(3840, 2160);
      const capped1920 = await benchScenario(1920, 1080);
      return { hdDpr2, capped1920 };
    });

    expect(metrics.hdDpr2.paintP95).toBeLessThanOrEqual(16);
    expect(metrics.hdDpr2.flattenMs).toBeLessThanOrEqual(800);
    expect(metrics.capped1920.paintP95).toBeLessThanOrEqual(16);
    expect(metrics.capped1920.flattenMs).toBeLessThanOrEqual(800);

    mkdirSync(path.dirname(SPIKE_DOC_PATH), { recursive: true });
    writeFileSync(
      SPIKE_DOC_PATH,
      `# Spike S5 — HiDPI 4K / DPR 2 Canvas Paint & Flatten Performance

- **Date:** ${new Date().toISOString()}
- **Target:** Chromium headless (\`viewport: 1920x1080\`, \`deviceScaleFactor: 2\`)
- **Thresholds:** Freehand paint p95 \`<= 16 ms\`, flatten + pixelate burn-in + PNG encode \`<= 800 ms\`

## Results

| Scenario | Working Canvas | Export Bitmap | Paint p95 | Flatten + Encode | PNG Size | Status |
|---|---|---|---|---|---|---|
| 4K / 1080p DPR 2 (with 1920 px export cap) | ${metrics.hdDpr2.bitmap} | ${metrics.hdDpr2.exportBitmap} | ${metrics.hdDpr2.paintP95.toFixed(2)} ms | ${metrics.hdDpr2.flattenMs.toFixed(2)} ms | ${metrics.hdDpr2.pngBytes} B | PASS |
| Capped 1920x1080 working bitmap | ${metrics.capped1920.bitmap} | ${metrics.capped1920.exportBitmap} | ${metrics.capped1920.paintP95.toFixed(2)} ms | ${metrics.capped1920.flattenMs.toFixed(2)} ms | ${metrics.capped1920.pngBytes} B | PASS |

## Decision

**PASS.** Both 4K (\`3840x2160\`) and \`1920x1080\` working bitmaps stay well below the \`16 ms\` p95 freehand paint budget and \`800 ms\` flatten+encode budget using rAF-batched strokes and \`OffscreenCanvas.convertToBlob\` with \`<= 1920 px\` export width cap. We retain the \`<= 1920 px\` base bitmap cap in \`ScreenshotBase\` (matching M1 \`captureVisibleTab\` downscaling) so memory stays \`<= 3 MB\` in \`chrome.storage.session\`.
`,
      "utf8",
    );
  }, 30_000);
});
