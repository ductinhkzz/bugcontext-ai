import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

interface Violation {
  readonly file: string;
  readonly reason: string;
}

const GOOGLE_FONTS_RE = /fonts\.googleapis|fonts\.gstatic/i;
const EXTERNAL_CSS_IMPORT_RE = /@import\s+(?:url\s*\(\s*)?["']?\s*(?:https?:)?\/\//i;
const EXTERNAL_CSS_URL_RE = /url\s*\(\s*["']?\s*(?:https?:)?\/\//i;
const EXTERNAL_LINK_HREF_RE = /<link\b[^>]*\bhref\s*=\s*["']\s*(?:https?:)?\/\//i;
const RAW_HEX_RE = /(?<![\w&])#[0-9a-fA-F]{3,8}\b/;

function walkFiles(dir: string, exts: readonly string[]): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => full.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

function stripCommentsAndStrings(source: string): string {
  return stripComments(source).replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""');
}

function scanFontAndExternalCss(
  rel: string,
  raw: string,
  violations: Violation[],
  checkLinkHref = false,
): void {
  if (GOOGLE_FONTS_RE.test(raw)) {
    violations.push({ file: rel, reason: "Forbidden Google Fonts CDN reference" });
  }
  if (EXTERNAL_CSS_IMPORT_RE.test(raw)) {
    violations.push({ file: rel, reason: "Forbidden external CSS @import URL" });
  }
  if (EXTERNAL_CSS_URL_RE.test(raw)) {
    violations.push({ file: rel, reason: "Forbidden external CSS url() reference" });
  }
  if (checkLinkHref && EXTERNAL_LINK_HREF_RE.test(raw)) {
    violations.push({ file: rel, reason: "Forbidden external <link> resource URL" });
  }
}

export function runPrivacyScan(rootDir = REPO_ROOT): Violation[] {
  const violations: Violation[] = [];
  const srcDir = path.join(rootDir, "src");
  const sidepanelDir = path.join(srcDir, "sidepanel");
  const sidepanelHtmlPath = path.join(rootDir, "sidepanel.html");
  const legalDir = path.join(rootDir, "legal-site");

  const srcFiles = walkFiles(srcDir, [".ts", ".tsx"]);
  const allowedNetworkHook = path.join(srcDir, "capture", "main-world", "network-hook.ts");

  for (const file of srcFiles) {
    const raw = readFileSync(file, "utf8");
    const code = stripComments(raw);
    const codeNoStrings = stripCommentsAndStrings(raw);
    const rel = path.relative(rootDir, file);

    if (file !== allowedNetworkHook) {
      if (/\bfetch\s*\(/.test(codeNoStrings)) {
        violations.push({ file: rel, reason: "Forbidden fetch() call outside network-hook.ts" });
      }
      if (/\bnew\s+XMLHttpRequest\b/.test(codeNoStrings)) {
        violations.push({ file: rel, reason: "Forbidden XMLHttpRequest usage" });
      }
      if (/\bnew\s+WebSocket\b/.test(codeNoStrings)) {
        violations.push({ file: rel, reason: "Forbidden WebSocket usage" });
      }
      if (/\bnew\s+EventSource\b/.test(codeNoStrings)) {
        violations.push({ file: rel, reason: "Forbidden EventSource usage" });
      }
      if (/\bsendBeacon\s*\(/.test(codeNoStrings)) {
        violations.push({ file: rel, reason: "Forbidden navigator.sendBeacon usage" });
      }
    }

    if (file.includes(`${path.sep}src${path.sep}domain${path.sep}`)) {
      if (/\b(chrome|window|document|navigator|OffscreenCanvas)\b/.test(codeNoStrings)) {
        violations.push({ file: rel, reason: "DOM/Chrome global reference inside src/domain/" });
      }
    }

    if (/data-ad-container|adsbygoogle|googlesyndication/i.test(raw)) {
      violations.push({ file: rel, reason: "Forbidden ad container or AdSense reference in src/" });
    }

    if (/TRUSTED_AND_UNTRUSTED_CONTEXTS|chrome\.downloads/.test(code)) {
      violations.push({
        file: rel,
        reason: "Forbidden untrusted storage access or chrome.downloads",
      });
    }

    if (/\beval\s*\(/.test(codeNoStrings)) {
      violations.push({ file: rel, reason: "Forbidden eval() usage" });
    }

    if (/\bnew\s+Function\b/.test(codeNoStrings)) {
      violations.push({ file: rel, reason: "Forbidden new Function() usage" });
    }
  }

  if (existsSync(sidepanelHtmlPath)) {
    const rawHtml = readFileSync(sidepanelHtmlPath, "utf8");
    scanFontAndExternalCss("sidepanel.html", rawHtml, violations, true);
  }

  const sidepanelFiles = walkFiles(sidepanelDir, [".ts", ".tsx", ".css"]);
  for (const file of sidepanelFiles) {
    const raw = readFileSync(file, "utf8");
    const rel = path.relative(rootDir, file);
    scanFontAndExternalCss(rel, raw, violations);

    if (file.endsWith(".tsx")) {
      const code = stripComments(raw);
      if (RAW_HEX_RE.test(code)) {
        violations.push({
          file: rel,
          reason: "Forbidden raw hex color literal in src/sidepanel/**/*.tsx; use CSS tokens",
        });
      }
    }
  }

  const legalFiles = walkFiles(legalDir, [".html", ".css"]);
  for (const file of legalFiles) {
    const raw = readFileSync(file, "utf8");
    const rel = path.relative(rootDir, file);
    if (
      /data-ad-container|adsbygoogle|googlesyndication|fonts\.googleapis|fonts\.gstatic/i.test(raw)
    ) {
      violations.push({ file: rel, reason: "Forbidden ad or external font in M1 legal-site/" });
    }
  }

  return violations;
}

if (import.meta.main) {
  const violations = runPrivacyScan();
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`PRIVACY SCAN VIOLATION [${v.file}]: ${v.reason}`);
    }
    process.exit(1);
  }
  console.log("scan-privacy: OK (0 violations)");
}
