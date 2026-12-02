import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { EXTENSION_VERSION } from "@/contracts/version";
import { buildCwsZip } from "../../../scripts/build-cws-zip";
import { verifyCwsZip } from "../../../scripts/verify-cws-zip";

describe("CWS zip build and parity verification", () => {
  test("verifies byte-for-byte parity, version, and required M2 assets, and detects drift", () => {
    const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "bugcontext-zip-"));
    try {
      const distDir = path.join(tmpRoot, "dist");
      const assetsDir = path.join(distDir, "assets");
      mkdirSync(assetsDir, { recursive: true });

      writeFileSync(
        path.join(distDir, "manifest.json"),
        JSON.stringify({ manifest_version: 3, version: EXTENSION_VERSION }),
      );
      writeFileSync(path.join(distDir, "framework-probe.js"), "console.log('probe');");
      writeFileSync(path.join(assetsDir, "annotator-abc123.js"), "export const a = 1;");
      writeFileSync(path.join(assetsDir, "playwright-spec-def456.js"), "export const p = 2;");

      buildCwsZip(tmpRoot);
      const valid = verifyCwsZip(tmpRoot);
      expect(valid.ok).toBe(true);
      expect(valid.errors).toEqual([]);
      expect(valid.entryCount).toBe(4);

      // Mutate dist/ without rebuilding zip -> parity failure
      writeFileSync(path.join(distDir, "framework-probe.js"), "console.log('modified');");
      const drifted = verifyCwsZip(tmpRoot);
      expect(drifted.ok).toBe(false);
      expect(drifted.errors.some((e) => e.includes("Byte mismatch"))).toBe(true);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
