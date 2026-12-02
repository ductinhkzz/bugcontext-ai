import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const DIST_DIR = path.join(REPO_ROOT, "dist");
const OUT_ZIP = path.join(REPO_ROOT, "dist-cws.zip");
const MAX_CWS_BYTES = 1024 * 1024;

function collectEntries(dir: string, baseDir: string, out: Record<string, Uint8Array>): void {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectEntries(full, baseDir, out);
    } else {
      const rel = path.relative(baseDir, full).split(path.sep).join("/");
      out[rel] = new Uint8Array(readFileSync(full));
    }
  }
}

if (!existsSync(DIST_DIR)) {
  console.error("dist/ not found. Run vite build first.");
  process.exit(1);
}

const entries: Record<string, Uint8Array> = {};
collectEntries(DIST_DIR, DIST_DIR, entries);
const zipped = zipSync(entries, { level: 9 });
writeFileSync(OUT_ZIP, zipped);

if (zipped.length > MAX_CWS_BYTES) {
  console.error(`dist-cws.zip exceeds 1 MB (${zipped.length} bytes)`);
  process.exit(1);
}

console.log(`Built dist-cws.zip (${(zipped.length / 1024).toFixed(2)} KB)`);
