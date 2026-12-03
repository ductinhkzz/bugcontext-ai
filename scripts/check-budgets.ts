import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { ZIP_MAX_BYTES } from "./build-cws-zip";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const DIST_DIR = path.join(REPO_ROOT, "dist");

interface BudgetRule {
  readonly label: string;
  readonly maxBytes: number;
  readonly resolveGraph: () => string[];
}

const STATIC_FROM_RE =
  /(?:^|[;\n}])\s*(?:import|export)\s*(?:\*\s*as\s+[\w$]+|\{[^}]*\}|[\w$]+(?:\s*,\s*(?:\{[^}]*\}|\*\s*as\s+[\w$]+))?)\s*from\s*["']([^"']+\.js)["']/g;
const STATIC_SIDE_EFFECT_RE = /(?:^|[;\n}])\s*import\s*["']([^"']+\.js)["']/g;
const LAZY_CHUNK_RE = /\/assets\/(annotator|playwright-spec)-[^/]+\.js$/;

export function extractStaticJsImports(source: string): string[] {
  const specs: string[] = [];
  for (const match of source.matchAll(STATIC_FROM_RE)) {
    const spec = match[1];
    if (spec) specs.push(spec);
  }
  for (const match of source.matchAll(STATIC_SIDE_EFFECT_RE)) {
    const spec = match[1];
    if (spec) specs.push(spec);
  }
  return specs;
}

export function collectStaticJsGraph(entryFiles: readonly string[]): string[] {
  const visited = new Set<string>();
  const queue = entryFiles.map((f) => path.resolve(f));

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current) || !existsSync(current)) {
      continue;
    }
    visited.add(current);
    const code = readFileSync(current, "utf8");
    for (const spec of extractStaticJsImports(code)) {
      if (!spec.startsWith(".")) continue;
      const target = path.resolve(path.dirname(current), spec);
      if (!visited.has(target)) {
        queue.push(target);
      }
    }
  }

  return Array.from(visited);
}

export function resolveSidepanelStartupEntries(distDir = DIST_DIR): string[] {
  const htmlPath = path.join(distDir, "sidepanel.html");
  if (!existsSync(htmlPath)) {
    return [];
  }
  const html = readFileSync(htmlPath, "utf8");
  const entryFiles: string[] = [];

  const scriptRe = /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+\.js)["'][^>]*>/gi;
  const preloadRe =
    /<link\b[^>]*\brel=["']modulepreload["'][^>]*\bhref=["']([^"']+\.js)["'][^>]*>/gi;

  for (const re of [scriptRe, preloadRe]) {
    for (const match of html.matchAll(re)) {
      const ref = match[1];
      if (!ref) continue;
      const rel = ref.replace(/^\/+/, "");
      entryFiles.push(path.join(distDir, rel));
    }
  }

  return collectStaticJsGraph(entryFiles);
}

function findMatchingAssets(prefix: string, distDir = DIST_DIR): string[] {
  const assetsDir = path.join(distDir, "assets");
  if (!existsSync(assetsDir)) {
    return [];
  }
  return readdirSync(assetsDir)
    .filter((name) => name.startsWith(prefix) && name.endsWith(".js"))
    .map((name) => path.join(assetsDir, name));
}

export const FONT_MIN_BYTES = 8 * 1024;
export const FONT_TOTAL_MAX_BYTES = 90 * 1024;
export const REQUIRED_FONT_PATHS = [
  "fonts/inter-latin.woff2",
  "fonts/jetbrains-mono-latin.woff2",
] as const;

export function hasWoff2Magic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x77 &&
    bytes[1] === 0x4f &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x32
  );
}

export interface FontValidationResult {
  readonly errors: readonly string[];
  readonly totalBytes: number;
  readonly details: readonly string[];
}

export function validateFontBundle(
  entries: Readonly<Record<string, Uint8Array>>,
): FontValidationResult {
  const errors: string[] = [];
  const details: string[] = [];
  let totalBytes = 0;

  for (const fontPath of REQUIRED_FONT_PATHS) {
    const bytes = entries[fontPath];
    if (!bytes) {
      errors.push(`Missing required font: ${fontPath}`);
      continue;
    }
    totalBytes += bytes.length;
    if (!hasWoff2Magic(bytes)) {
      errors.push(`Invalid wOF2 magic header in ${fontPath}`);
    }
    if (bytes.length < FONT_MIN_BYTES) {
      errors.push(`Font ${fontPath} is ${bytes.length} bytes (minimum >= ${FONT_MIN_BYTES} bytes)`);
    }
    details.push(`${fontPath} (${(bytes.length / 1024).toFixed(2)} KB)`);
  }

  if (totalBytes > FONT_TOTAL_MAX_BYTES) {
    errors.push(
      `Combined local fonts size is ${totalBytes} bytes (limit <= ${FONT_TOTAL_MAX_BYTES} bytes)`,
    );
  }

  const duplicatedInAssets = Object.keys(entries)
    .filter((key) => key.startsWith("assets/") && key.endsWith(".woff2"))
    .sort();
  if (duplicatedInAssets.length > 0) {
    errors.push(`Duplicate .woff2 files found in assets/: ${duplicatedInAssets.join(", ")}`);
  }

  return { errors, totalBytes, details };
}

function collectFontAndAssetWoff2Entries(distDir: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const fontPath of REQUIRED_FONT_PATHS) {
    const full = path.join(distDir, fontPath);
    if (existsSync(full)) {
      out[fontPath] = new Uint8Array(readFileSync(full));
    }
  }
  const assetsDir = path.join(distDir, "assets");
  if (existsSync(assetsDir)) {
    for (const name of readdirSync(assetsDir)) {
      if (name.endsWith(".woff2")) {
        const full = path.join(assetsDir, name);
        out[`assets/${name}`] = new Uint8Array(readFileSync(full));
      }
    }
  }
  return out;
}

const RULES: readonly BudgetRule[] = [
  {
    label: "dist/capture-main.js",
    maxBytes: 8 * 1024,
    resolveGraph: () => [path.join(DIST_DIR, "capture-main.js")],
  },
  {
    label: "dist/capture-isolated.js",
    maxBytes: 15 * 1024,
    resolveGraph: () => [path.join(DIST_DIR, "capture-isolated.js")],
  },
  {
    label: "dist/framework-probe.js",
    maxBytes: 6 * 1024,
    resolveGraph: () => [path.join(DIST_DIR, "framework-probe.js")],
  },
  {
    label: "dist/background.js (startup graph)",
    maxBytes: 10 * 1024,
    resolveGraph: () => collectStaticJsGraph([path.join(DIST_DIR, "background.js")]),
  },
  {
    label: "dist/sidepanel.html (initial JS graph)",
    maxBytes: 120 * 1024,
    resolveGraph: () => resolveSidepanelStartupEntries(DIST_DIR),
  },
  {
    label: "dist/assets/annotator-*.js (lazy chunk)",
    maxBytes: 25 * 1024,
    resolveGraph: () => findMatchingAssets("annotator-", DIST_DIR),
  },
  {
    label: "dist/assets/playwright-spec-*.js (lazy chunk)",
    maxBytes: 8 * 1024,
    resolveGraph: () => findMatchingAssets("playwright-spec-", DIST_DIR),
  },
];

function checkAllBudgets(): boolean {
  let failed = false;

  for (const rule of RULES) {
    const files = rule.resolveGraph().filter((f) => existsSync(f));
    if (files.length === 0) {
      console.error(`BUDGET MISSING: ${rule.label}`);
      failed = true;
      continue;
    }
    let measured = 0;
    for (const file of files) {
      measured += gzipSync(readFileSync(file)).length;
    }
    const kb = (measured / 1024).toFixed(2);
    const limitKb = (rule.maxBytes / 1024).toFixed(0);
    const relFiles = files.map((f) => path.relative(DIST_DIR, f)).join(", ");
    if (measured > rule.maxBytes) {
      console.error(
        `BUDGET EXCEEDED: ${rule.label} is ${kb} KB gzip (limit <= ${limitKb} KB) [${relFiles}]`,
      );
      failed = true;
    } else {
      console.log(
        `BUDGET OK: ${rule.label} = ${kb} KB gzip (limit <= ${limitKb} KB) [${relFiles}]`,
      );
    }
  }

  const startupEntries = resolveSidepanelStartupEntries(DIST_DIR);
  const leakedLazyChunks = startupEntries.filter((f) =>
    LAZY_CHUNK_RE.test(f.split(path.sep).join("/")),
  );
  if (leakedLazyChunks.length > 0) {
    const relLeaks = leakedLazyChunks.map((f) => path.relative(DIST_DIR, f)).join(", ");
    console.error(
      `INITIAL GRAPH VIOLATION: lazy chunks reachable from sidepanel.html startup graph [${relLeaks}]`,
    );
    failed = true;
  } else {
    console.log("INITIAL GRAPH OK: annotator and playwright-spec chunks excluded from startup");
  }

  const fontCheck = validateFontBundle(collectFontAndAssetWoff2Entries(DIST_DIR));
  if (fontCheck.errors.length > 0) {
    for (const err of fontCheck.errors) {
      console.error(`FONT BUDGET VIOLATION: ${err}`);
    }
    failed = true;
  } else {
    console.log(
      `BUDGET OK: dist/fonts/*.woff2 = ${(fontCheck.totalBytes / 1024).toFixed(2)} KB raw (limit <= ${FONT_TOTAL_MAX_BYTES / 1024} KB) [${fontCheck.details.join(", ")}]`,
    );
  }

  const cwsZip = path.join(REPO_ROOT, "dist-cws.zip");
  if (existsSync(cwsZip)) {
    const size = statSync(cwsZip).size;
    if (size > ZIP_MAX_BYTES) {
      console.error(`BUDGET EXCEEDED: dist-cws.zip is ${size} bytes (limit <= ${ZIP_MAX_BYTES})`);
      failed = true;
    } else {
      console.log(
        `BUDGET OK: dist-cws.zip = ${(size / 1024).toFixed(2)} KB (limit <= ${ZIP_MAX_BYTES / 1024} KB)`,
      );
    }
  }

  return !failed;
}

if (import.meta.main) {
  if (!checkAllBudgets()) {
    process.exit(1);
  }
}
