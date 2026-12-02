import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const DIST_DIR = path.join(REPO_ROOT, "dist");

interface BudgetRule {
  readonly label: string;
  readonly maxBytes: number;
  readonly resolveGraph: () => string[];
}

const STATIC_FROM_RE = /\b(?:import|export)\s+[^"'()]*?\bfrom\s*["']([^"']+\.js)["']/g;
const STATIC_SIDE_EFFECT_RE = /(?:^|[;\n])\s*import\s*["']([^"']+\.js)["']/g;

function extractStaticJsImports(source: string): string[] {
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

function collectStaticJsGraph(entryFiles: readonly string[]): string[] {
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

function resolveSidepanelStartupEntries(): string[] {
  const htmlPath = path.join(DIST_DIR, "sidepanel.html");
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
      entryFiles.push(path.join(DIST_DIR, rel));
    }
  }

  return collectStaticJsGraph(entryFiles);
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
    label: "dist/background.js (startup graph)",
    maxBytes: 10 * 1024,
    resolveGraph: () => collectStaticJsGraph([path.join(DIST_DIR, "background.js")]),
  },
  {
    label: "dist/sidepanel.html (initial JS graph)",
    maxBytes: 120 * 1024,
    resolveGraph: resolveSidepanelStartupEntries,
  },
];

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
    console.log(`BUDGET OK: ${rule.label} = ${kb} KB gzip (limit <= ${limitKb} KB) [${relFiles}]`);
  }
}

const cwsZip = path.join(REPO_ROOT, "dist-cws.zip");
if (existsSync(cwsZip)) {
  const size = statSync(cwsZip).size;
  if (size > 1024 * 1024) {
    console.error(`BUDGET EXCEEDED: dist-cws.zip is ${size} bytes (limit <= 1 MB)`);
    failed = true;
  } else {
    console.log(`BUDGET OK: dist-cws.zip = ${(size / 1024).toFixed(2)} KB (limit <= 1024 KB)`);
  }
}

if (failed) {
  process.exit(1);
}
