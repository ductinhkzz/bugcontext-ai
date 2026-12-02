import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
export const ZIP_MAX_BYTES = 1_048_576;

export function collectDistEntries(
  dir: string,
  baseDir: string,
  out: Record<string, Uint8Array> = {},
): Record<string, Uint8Array> {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectDistEntries(full, baseDir, out);
    } else {
      const rel = path.relative(baseDir, full).split(path.sep).join("/");
      out[rel] = new Uint8Array(readFileSync(full));
    }
  }
  return out;
}

export function buildCwsZip(repoRoot = REPO_ROOT): number {
  const distDir = path.join(repoRoot, "dist");
  const outZip = path.join(repoRoot, "dist-cws.zip");
  if (!existsSync(distDir)) {
    throw new Error("dist/ not found. Run vite build first.");
  }

  const entries = collectDistEntries(distDir, distDir);
  const zipped = zipSync(entries, { level: 9 });
  writeFileSync(outZip, zipped);

  if (zipped.length > ZIP_MAX_BYTES) {
    throw new Error(`dist-cws.zip exceeds 1 MB (${zipped.length} bytes)`);
  }
  return zipped.length;
}

if (import.meta.main) {
  try {
    const bytes = buildCwsZip(REPO_ROOT);
    console.log(`Built dist-cws.zip (${(bytes / 1024).toFixed(2)} KB)`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
