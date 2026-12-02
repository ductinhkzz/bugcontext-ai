import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { runPrivacyScan } from "../../../scripts/scan-privacy";

const REPO_ROOT = path.resolve(import.meta.dir, "../../..");

describe("privacy & M1 compliance scan", () => {
  test("zero outbound network calls, zero DOM leaks in domain, and zero ad containers", () => {
    const violations = runPrivacyScan(REPO_ROOT);
    expect(violations).toEqual([]);
  });

  test("forbids eval() and new Function() in src/ while ignoring comments and strings", () => {
    const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "bugcontext-privacy-"));
    try {
      const srcDir = path.join(tmpRoot, "src");
      mkdirSync(srcDir, { recursive: true });
      writeFileSync(
        path.join(srcDir, "safe.ts"),
        `// eval("ignore") and new Function("ignore")\nexport const msg = "eval('safe') new Function('safe')";\n`,
      );
      writeFileSync(path.join(srcDir, "bad-eval.ts"), `export const x = eval("1 + 1");\n`);
      writeFileSync(
        path.join(srcDir, "bad-fn.ts"),
        `export const fn = new Function("return 1");\n`,
      );

      const violations = runPrivacyScan(tmpRoot);
      expect(violations.some((v) => v.file.endsWith("safe.ts"))).toBe(false);
      expect(
        violations.some((v) => v.file.endsWith("bad-eval.ts") && v.reason.includes("eval")),
      ).toBe(true);
      expect(
        violations.some((v) => v.file.endsWith("bad-fn.ts") && v.reason.includes("Function")),
      ).toBe(true);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test("M1 legal routes exist without ads and include required SEO metadata", () => {
    const htmlRoutes = [
      { file: "legal-site/index.html", canonical: "https://bugcontext.dev/" },
      { file: "legal-site/about/index.html", canonical: "https://bugcontext.dev/about" },
      { file: "legal-site/privacy/index.html", canonical: "https://bugcontext.dev/privacy" },
      { file: "legal-site/terms/index.html", canonical: "https://bugcontext.dev/terms" },
      { file: "legal-site/contact/index.html", canonical: "https://bugcontext.dev/contact" },
    ];
    expect(existsSync(path.join(REPO_ROOT, "legal-site/styles.css"))).toBe(true);

    for (const route of htmlRoutes) {
      const fullPath = path.join(REPO_ROOT, route.file);
      expect(existsSync(fullPath)).toBe(true);
      const html = readFileSync(fullPath, "utf8");
      expect(html).toMatch(/<meta\s+name=["']description["']\s+content=["'][^"']+["']/i);
      expect(html).toContain(`<link rel="canonical" href="${route.canonical}"`);
      expect(html).toMatch(/<meta\s+property=["']og:title["']\s+content=["'][^"']+["']/i);
      expect(html).toMatch(/<meta\s+property=["']og:description["']\s+content=["'][^"']+["']/i);
      expect(html).not.toMatch(/data-ad-container|adsbygoogle|googlesyndication/i);
    }
  });

  test("legal-site contact page includes both mailto and GitHub Issues support links", () => {
    const contactHtml = readFileSync(path.join(REPO_ROOT, "legal-site/contact/index.html"), "utf8");
    expect(contactHtml).toContain("mailto:support@bugcontext.dev");
    expect(contactHtml).toMatch(/https:\/\/github\.com\/[^"']+\/issues/i);
  });
});
