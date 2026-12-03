import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { EXTENSION_VERSION } from "../src/contracts/version";
import { collectDistEntries, ZIP_MAX_BYTES } from "./build-cws-zip";
import { validateFontBundle } from "./check-budgets";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

export interface CwsZipVerificationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly zipBytes: number;
  readonly entryCount: number;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function verifyCwsZip(repoRoot = REPO_ROOT): CwsZipVerificationResult {
  const errors: string[] = [];
  const distDir = path.join(repoRoot, "dist");
  const zipPath = path.join(repoRoot, "dist-cws.zip");

  if (!existsSync(distDir)) {
    errors.push("dist/ directory does not exist.");
    return { ok: false, errors, zipBytes: 0, entryCount: 0 };
  }
  if (!existsSync(zipPath)) {
    errors.push("dist-cws.zip does not exist.");
    return { ok: false, errors, zipBytes: 0, entryCount: 0 };
  }

  const zipBytes = statSync(zipPath).size;
  if (zipBytes > ZIP_MAX_BYTES) {
    errors.push(`dist-cws.zip exceeds ${ZIP_MAX_BYTES} bytes (${zipBytes} bytes).`);
  }

  const zipEntries = unzipSync(new Uint8Array(readFileSync(zipPath)));
  const distEntries = collectDistEntries(distDir, distDir);

  const zipKeys = Object.keys(zipEntries).sort();
  const distKeys = Object.keys(distEntries).sort();

  for (const key of distKeys) {
    if (!zipEntries[key]) {
      errors.push(`Missing entry in dist-cws.zip: ${key}`);
    }
  }
  for (const key of zipKeys) {
    const distBytes = distEntries[key];
    const zipEntryBytes = zipEntries[key];
    if (!distBytes) {
      errors.push(`Extra entry in dist-cws.zip not in dist/: ${key}`);
    } else if (!zipEntryBytes || !bytesEqual(distBytes, zipEntryBytes)) {
      errors.push(`Byte mismatch between dist/ and dist-cws.zip for: ${key}`);
    }
  }

  const manifestBytes = zipEntries["manifest.json"];
  if (!manifestBytes) {
    errors.push("manifest.json missing from dist-cws.zip.");
  } else {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(manifestBytes)) as {
        readonly version?: unknown;
        readonly name?: unknown;
        readonly short_name?: unknown;
        readonly description?: unknown;
      };
      if (parsed.version !== EXTENSION_VERSION) {
        errors.push(
          `manifest.json version mismatch: expected ${EXTENSION_VERSION}, got ${String(parsed.version)}`,
        );
      }
      if (typeof parsed.name !== "string" || parsed.name.length === 0 || parsed.name.length > 75) {
        errors.push(
          `manifest.json name must be 1..75 chars for CWS (got ${typeof parsed.name === "string" ? parsed.name.length : typeof parsed.name}).`,
        );
      }
      if (typeof parsed.short_name === "string" && parsed.short_name.length > 12) {
        errors.push(
          `manifest.json short_name must be <= 12 chars for CWS (got ${parsed.short_name.length}).`,
        );
      }
      if (
        typeof parsed.description !== "string" ||
        parsed.description.length === 0 ||
        parsed.description.length > 132
      ) {
        errors.push(
          `manifest.json description must be 1..132 chars for CWS (got ${typeof parsed.description === "string" ? parsed.description.length : typeof parsed.description}).`,
        );
      }
    } catch {
      errors.push("manifest.json inside dist-cws.zip is invalid JSON.");
    }
  }

  if (!zipEntries["framework-probe.js"]) {
    errors.push("framework-probe.js missing from dist-cws.zip.");
  }
  if (!zipKeys.some((k) => /^assets\/annotator-.*\.js$/.test(k))) {
    errors.push("Lazy chunk assets/annotator-*.js missing from dist-cws.zip.");
  }
  if (!zipKeys.some((k) => /^assets\/playwright-spec-.*\.js$/.test(k))) {
    errors.push("Lazy chunk assets/playwright-spec-*.js missing from dist-cws.zip.");
  }

  const fontCheck = validateFontBundle(zipEntries);
  for (const fontErr of fontCheck.errors) {
    errors.push(fontErr);
  }

  return {
    ok: errors.length === 0,
    errors,
    zipBytes,
    entryCount: zipKeys.length,
  };
}

if (import.meta.main) {
  const result = verifyCwsZip(REPO_ROOT);
  if (!result.ok) {
    for (const err of result.errors) {
      console.error(`VERIFY-CWS-ZIP FAILED: ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `verify-cws-zip: OK (${result.entryCount} entries, ${(result.zipBytes / 1024).toFixed(2)} KB <= ${ZIP_MAX_BYTES / 1024} KB, version ${EXTENSION_VERSION})`,
  );
}
