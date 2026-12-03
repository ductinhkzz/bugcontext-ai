import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { BUNDLE_SCHEMA_VERSION, EXTENSION_VERSION } from "@/contracts";
import { buildBugBundle } from "@/domain/bundle-builder";
import { createEmptySession } from "@/domain/session-reducer";

const REPO_ROOT = path.resolve(import.meta.dir, "../../..");

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("version sync compliance", () => {
  test("syncs EXTENSION_VERSION across package.json, manifest.json, and buildBugBundle", () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")) as {
      version: string;
    };
    const manifest = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "public/manifest.json"), "utf8"),
    ) as { version: string };

    expect(EXTENSION_VERSION).toBe("1.2.0");
    expect(BUNDLE_SCHEMA_VERSION).toBe(1.1);
    expect(pkg.version).toBe(EXTENSION_VERSION);
    expect(manifest.version).toBe(EXTENSION_VERSION);

    const session = createEmptySession({
      sessionId: "sync-1",
      tabId: 1,
      origin: "https://example.com",
      startedAt: 100,
      env: {
        url: "https://example.com/",
        title: "Sync",
        userAgent: "Chrome",
        viewport: { width: 1280, height: 800 },
        dpr: 1,
        locale: "en-US",
        timezone: "UTC",
        colorScheme: "light",
        capturedAt: "2026-12-02T00:00:00.000Z",
        iframesCaptured: false,
      },
    });
    const bundle = buildBugBundle(session);
    expect(bundle.generator.version).toBe(EXTENSION_VERSION);
    expect(bundle.schemaVersion).toBe(BUNDLE_SCHEMA_VERSION);
  });

  test("forbids stale 1.0.1 and 1.1.0 version literals anywhere in src/", () => {
    const srcFiles = collectTsFiles(path.join(REPO_ROOT, "src"));
    for (const file of srcFiles) {
      const content = readFileSync(file, "utf8");
      expect(content.includes("1.0.1")).toBe(false);
      expect(content.includes("1.1.0")).toBe(false);
    }
  });
});
