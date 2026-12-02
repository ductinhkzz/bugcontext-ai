import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

interface Violation {
  readonly file: string;
  readonly reason: string;
}

function walkFiles(dir: string, exts: readonly string[]): string[] {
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

export function runPrivacyScan(rootDir = REPO_ROOT): Violation[] {
  const violations: Violation[] = [];
  const srcDir = path.join(rootDir, "src");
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

  try {
    const legalFiles = walkFiles(legalDir, [".html", ".css"]);
    for (const file of legalFiles) {
      const raw = readFileSync(file, "utf8");
      const rel = path.relative(rootDir, file);
      if (/data-ad-container|adsbygoogle|googlesyndication|fonts\.googleapis/i.test(raw)) {
        violations.push({ file: rel, reason: "Forbidden ad or external font in M1 legal-site/" });
      }
    }
  } catch {
    // legal-site optional during isolated unit runs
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
