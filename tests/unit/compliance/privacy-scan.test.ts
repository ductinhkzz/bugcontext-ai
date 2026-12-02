import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { runPrivacyScan } from "../../../scripts/scan-privacy";

const REPO_ROOT = path.resolve(import.meta.dir, "../../..");

describe("privacy & M1 compliance scan", () => {
  test("zero outbound network calls, zero DOM leaks in domain, and zero ad containers", () => {
    const violations = runPrivacyScan(REPO_ROOT);
    expect(violations).toEqual([]);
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
