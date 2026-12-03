import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { resolveChromiumExecutable } from "../tests/e2e/e2e-helpers";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

interface AssetTarget {
  readonly svgPath: string;
  readonly pngPath: string;
  readonly width: number;
  readonly height: number;
}

const TARGETS: readonly AssetTarget[] = [
  {
    svgPath: path.join(REPO_ROOT, "store-assets/marquee-1280x800.svg"),
    pngPath: path.join(REPO_ROOT, "store-assets/marquee-1280x800.png"),
    width: 1280,
    height: 800,
  },
  {
    svgPath: path.join(REPO_ROOT, "store-assets/small-tile-440x280.svg"),
    pngPath: path.join(REPO_ROOT, "store-assets/small-tile-440x280.png"),
    width: 440,
    height: 280,
  },
];

export async function renderStoreAssets(targets: readonly AssetTarget[] = TARGETS): Promise<void> {
  const executablePath = resolveChromiumExecutable();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
  });

  try {
    for (const target of targets) {
      const svgMarkup = readFileSync(target.svgPath, "utf8");
      const page = await browser.newPage({
        viewport: { width: target.width, height: target.height },
        deviceScaleFactor: 1,
      });
      await page.setContent(
        `<!doctype html><html><body style="margin:0;padding:0;overflow:hidden;background:#0b0f17;">${svgMarkup}</body></html>`,
        { waitUntil: "load" },
      );
      const buffer = await page.screenshot({
        type: "png",
        clip: { x: 0, y: 0, width: target.width, height: target.height },
      });
      writeFileSync(target.pngPath, buffer);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  await renderStoreAssets();
  console.log("Rendered store-assets PNGs (1280x800, 440x280).");
}
