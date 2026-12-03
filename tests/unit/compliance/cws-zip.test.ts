import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { EXTENSION_VERSION } from "@/contracts/version";
import { buildCwsZip } from "../../../scripts/build-cws-zip";
import { FONT_MIN_BYTES } from "../../../scripts/check-budgets";
import { verifyCwsZip } from "../../../scripts/verify-cws-zip";

function makeValidWoff2(size = FONT_MIN_BYTES): Uint8Array {
  const bytes = new Uint8Array(size);
  // wOF2 magic: 0x774f4632
  bytes[0] = 0x77;
  bytes[1] = 0x4f;
  bytes[2] = 0x46;
  bytes[3] = 0x32;
  return bytes;
}

function createSyntheticDistFixture(tmpRoot: string): string {
  const distDir = path.join(tmpRoot, "dist");
  const assetsDir = path.join(distDir, "assets");
  const fontsDir = path.join(distDir, "fonts");
  mkdirSync(assetsDir, { recursive: true });
  mkdirSync(fontsDir, { recursive: true });

  writeFileSync(
    path.join(distDir, "manifest.json"),
    JSON.stringify({
      manifest_version: 3,
      version: EXTENSION_VERSION,
      name: "BugContext AI — Local Bug Context for Cursor & Claude",
      short_name: "BugContext",
      description:
        "100% local bug context for Cursor & Claude: repro steps, redacted 4xx/5xx, console/rejections, and annotated screenshots.",
    }),
  );
  writeFileSync(path.join(distDir, "framework-probe.js"), "console.log('probe');");
  writeFileSync(path.join(assetsDir, "annotator-abc123.js"), "export const a = 1;");
  writeFileSync(path.join(assetsDir, "playwright-spec-def456.js"), "export const p = 2;");
  writeFileSync(path.join(fontsDir, "inter-latin.woff2"), makeValidWoff2());
  writeFileSync(path.join(fontsDir, "jetbrains-mono-latin.woff2"), makeValidWoff2());

  return distDir;
}

describe("CWS zip build and parity verification", () => {
  test("verifies byte-for-byte parity, version, and required M2/M3 assets, and detects drift", () => {
    const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "bugcontext-zip-"));
    try {
      const distDir = createSyntheticDistFixture(tmpRoot);

      buildCwsZip(tmpRoot);
      const valid = verifyCwsZip(tmpRoot);
      expect(valid.ok).toBe(true);
      expect(valid.errors).toEqual([]);
      expect(valid.entryCount).toBe(6);

      // Mutate dist/ without rebuilding zip -> parity failure
      writeFileSync(path.join(distDir, "framework-probe.js"), "console.log('modified');");
      const drifted = verifyCwsZip(tmpRoot);
      expect(drifted.ok).toBe(false);
      expect(drifted.errors.some((e) => e.includes("Byte mismatch"))).toBe(true);

      // Oversized description > 132 chars -> CWS rejection failure
      const distDir2 = createSyntheticDistFixture(tmpRoot);
      writeFileSync(
        path.join(distDir2, "manifest.json"),
        JSON.stringify({
          manifest_version: 3,
          version: EXTENSION_VERSION,
          name: "BugContext AI",
          description: "x".repeat(133),
        }),
      );
      buildCwsZip(tmpRoot);
      const longDesc = verifyCwsZip(tmpRoot);
      expect(longDesc.ok).toBe(false);
      expect(longDesc.errors.some((e) => e.includes("description must be 1..132"))).toBe(true);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test("rejects missing, invalid-magic, undersized, oversized, and duplicated woff2 fonts", () => {
    const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "bugcontext-zip-fonts-"));
    try {
      const distDir = createSyntheticDistFixture(tmpRoot);
      const fontsDir = path.join(distDir, "fonts");

      // Invalid wOF2 magic
      writeFileSync(path.join(fontsDir, "inter-latin.woff2"), new Uint8Array(FONT_MIN_BYTES));
      buildCwsZip(tmpRoot);
      const badMagic = verifyCwsZip(tmpRoot);
      expect(badMagic.ok).toBe(false);
      expect(badMagic.errors.some((e) => e.includes("wOF2 magic"))).toBe(true);

      // Undersized font
      writeFileSync(path.join(fontsDir, "inter-latin.woff2"), makeValidWoff2(1024));
      buildCwsZip(tmpRoot);
      const tooSmall = verifyCwsZip(tmpRoot);
      expect(tooSmall.ok).toBe(false);
      expect(tooSmall.errors.some((e) => e.includes("minimum >="))).toBe(true);

      // Oversized combined fonts (> 90 KB)
      writeFileSync(path.join(fontsDir, "inter-latin.woff2"), makeValidWoff2(50 * 1024));
      writeFileSync(path.join(fontsDir, "jetbrains-mono-latin.woff2"), makeValidWoff2(50 * 1024));
      buildCwsZip(tmpRoot);
      const tooBig = verifyCwsZip(tmpRoot);
      expect(tooBig.ok).toBe(false);
      expect(tooBig.errors.some((e) => e.includes("Combined local fonts size"))).toBe(true);

      // Duplicated .woff2 in dist/assets/
      writeFileSync(path.join(fontsDir, "inter-latin.woff2"), makeValidWoff2());
      writeFileSync(path.join(fontsDir, "jetbrains-mono-latin.woff2"), makeValidWoff2());
      writeFileSync(path.join(distDir, "assets", "inter-latin-dup.woff2"), makeValidWoff2());
      buildCwsZip(tmpRoot);
      const dupAsset = verifyCwsZip(tmpRoot);
      expect(dupAsset.ok).toBe(false);
      expect(dupAsset.errors.some((e) => e.includes("Duplicate .woff2"))).toBe(true);

      // Missing required font
      rmSync(path.join(distDir, "assets", "inter-latin-dup.woff2"));
      rmSync(path.join(fontsDir, "jetbrains-mono-latin.woff2"));
      buildCwsZip(tmpRoot);
      const missingFont = verifyCwsZip(tmpRoot);
      expect(missingFont.ok).toBe(false);
      expect(missingFont.errors.some((e) => e.includes("Missing required font"))).toBe(true);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
