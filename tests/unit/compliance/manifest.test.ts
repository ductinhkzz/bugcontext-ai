import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "bun:test";

const REPO_ROOT = path.resolve(import.meta.dir, "../../..");

describe("MV3 manifest compliance", () => {
  test("enforces exact minimal permissions, empty host_permissions, and pinned CSP", () => {
    const raw = readFileSync(path.join(REPO_ROOT, "public/manifest.json"), "utf8");
    const manifest = JSON.parse(raw) as Record<string, unknown>;

    expect(manifest["manifest_version"]).toBe(3);
    expect(manifest["minimum_chrome_version"]).toBe("116");
    expect(manifest["permissions"]).toEqual(["activeTab", "scripting", "sidePanel", "storage"]);
    expect(manifest["host_permissions"]).toEqual([]);

    const forbiddenKeys = [
      "optional_host_permissions",
      "content_scripts",
      "web_accessible_resources",
    ];
    for (const key of forbiddenKeys) {
      expect(manifest[key]).toBeUndefined();
    }

    const forbiddenPerms = new Set([
      "debugger",
      "identity",
      "downloads",
      "tabs",
      "webRequest",
      "webNavigation",
      "clipboardRead",
      "offscreen",
      "cookies",
      "<all_urls>",
    ]);
    for (const perm of manifest["permissions"] as string[]) {
      expect(forbiddenPerms.has(perm)).toBe(false);
    }

    const csp = (manifest["content_security_policy"] as Record<string, string>)["extension_pages"];
    expect(csp).toBe(
      "script-src 'self'; object-src 'none'; connect-src 'self' data: blob:; img-src 'self' data: blob:; default-src 'self'",
    );
  });
});
