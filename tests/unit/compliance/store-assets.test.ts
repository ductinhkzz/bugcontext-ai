import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { EXTENSION_VERSION } from "@/contracts/version";

const REPO_ROOT = path.resolve(import.meta.dir, "../../..");

function readPngDimensions(filePath: string): { readonly width: number; readonly height: number } {
  const buf = readFileSync(filePath);
  const magic = Array.from(buf.subarray(0, 8));
  expect(magic).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunkType = buf.subarray(12, 16).toString("ascii");
  expect(chunkType).toBe("IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe("Chrome Web Store assets & compliance", () => {
  test("listing.md satisfies short description <= 132 chars, version sync, canonical links, and zero cloud claims", () => {
    const listing = readFileSync(path.join(REPO_ROOT, "store-assets/listing.md"), "utf8");
    const shortMatch = listing.match(/## Short Summary[^\n]*\n+```text\n([^\n]+)\n```/);
    expect(shortMatch).not.toBeNull();
    const shortDesc = shortMatch?.[1]?.trim() ?? "";
    expect(shortDesc.length).toBeGreaterThan(20);
    expect(shortDesc.length).toBeLessThanOrEqual(132);

    expect(listing).toContain(EXTENSION_VERSION);
    expect(listing).toContain("https://bugcontext.dev/");
    expect(listing).toContain("https://bugcontext.dev/privacy");
    expect(listing).toContain("https://bugcontext.dev/contact");
    expect(listing).toContain("https://bugcontext.dev/about");
    expect(listing).toContain("https://bugcontext.dev/terms");

    // Verify no cloud-analysis marketing claims outside explicit negative disclaimer
    const withoutDisclaimer = listing.replace(
      /does not send prompts to any cloud model[^\n]*/gi,
      "",
    );
    expect(withoutDisclaimer).not.toMatch(
      /\bcloud AI\b|\bremote AI analysis\b|\bserver-side AI\b/i,
    );
  });

  test("privacy-justifications.md covers every manifest permission and matches legal-site/privacy/index.html", () => {
    const manifest = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "public/manifest.json"), "utf8"),
    ) as { readonly permissions: readonly string[]; readonly host_permissions: readonly string[] };
    const justifications = readFileSync(
      path.join(REPO_ROOT, "store-assets/privacy-justifications.md"),
      "utf8",
    );
    const legalPrivacy = readFileSync(
      path.join(REPO_ROOT, "legal-site/privacy/index.html"),
      "utf8",
    );

    expect(manifest.host_permissions).toEqual([]);
    for (const perm of manifest.permissions) {
      expect(justifications).toContain(`\`${perm}\``);
      expect(legalPrivacy).toContain(`<code>${perm}</code>`);
    }

    for (const requiredPhrase of [
      "framework-probe.js",
      "capture-main.js",
      "capture-isolated.js",
      "chrome.storage.session",
      "chrome.storage.local",
      "OffscreenCanvas",
    ]) {
      expect(justifications).toContain(requiredPhrase);
      expect(legalPrivacy).toContain(requiredPhrase);
    }

    expect(justifications).toContain("does not collect, transmit, store remotely, or sell");
    expect(justifications).toContain(`v${EXTENSION_VERSION}`);
    expect(legalPrivacy).toContain(
      "does not collect, transmit,\n            store remotely, or sell",
    );
    expect(legalPrivacy).toContain(`v${EXTENSION_VERSION}`);
    expect(justifications).toContain("unsafe-eval");
  });

  test("CHANGELOG.md and legal-site pages are synced to EXTENSION_VERSION with zero stale v1.1.0", () => {
    const changelog = readFileSync(path.join(REPO_ROOT, "CHANGELOG.md"), "utf8");
    expect(changelog).toContain(`## [${EXTENSION_VERSION}]`);

    for (const relPath of [
      "legal-site/index.html",
      "legal-site/about/index.html",
      "legal-site/privacy/index.html",
      "legal-site/terms/index.html",
      "legal-site/contact/index.html",
      "store-assets/listing.md",
      "store-assets/privacy-justifications.md",
      "store-assets/marquee-1280x800.svg",
      "store-assets/small-tile-440x280.svg",
    ]) {
      const content = readFileSync(path.join(REPO_ROOT, relPath), "utf8");
      expect(content).toContain(EXTENSION_VERSION.slice(0, 3));
      expect(content).not.toContain("1.1.0");
    }
  });

  test("store-assets PNG tiles and 1-5 screenshots have exact required pixel dimensions", () => {
    const marqueePng = path.join(REPO_ROOT, "store-assets/marquee-1280x800.png");
    const tilePng = path.join(REPO_ROOT, "store-assets/small-tile-440x280.png");
    expect(existsSync(marqueePng)).toBe(true);
    expect(existsSync(tilePng)).toBe(true);
    expect(readPngDimensions(marqueePng)).toEqual({ width: 1280, height: 800 });
    expect(readPngDimensions(tilePng)).toEqual({ width: 440, height: 280 });

    const screenshotsDir = path.join(REPO_ROOT, "store-assets/screenshots");
    expect(existsSync(screenshotsDir)).toBe(true);
    const pngs = readdirSync(screenshotsDir)
      .filter((f) => f.endsWith(".png"))
      .sort();
    expect(pngs.length).toBeGreaterThanOrEqual(1);
    expect(pngs.length).toBeLessThanOrEqual(5);
    for (const png of pngs) {
      expect(readPngDimensions(path.join(screenshotsDir, png))).toEqual({
        width: 1280,
        height: 800,
      });
    }
  });
});
