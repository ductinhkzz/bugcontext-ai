import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const REACT_FIXTURE_DIR = path.join(REPO_ROOT, "tests/fixtures/frameworks/react");
const REACT_DIST_DIR = path.join(REACT_FIXTURE_DIR, "dist");

export async function setupFrameworkFixtures(repoRoot = REPO_ROOT): Promise<void> {
  const reactEntry = path.join(repoRoot, "tests/fixtures/frameworks/react/app.tsx");
  const outDir = path.join(repoRoot, "tests/fixtures/frameworks/react/dist");
  const vueDevPath = path.join(repoRoot, "node_modules/vue/dist/vue.esm-browser.js");
  const vueProdPath = path.join(repoRoot, "node_modules/vue/dist/vue.esm-browser.prod.js");

  if (!existsSync(reactEntry)) {
    throw new Error(`Missing React fixture entry: ${reactEntry}`);
  }
  if (!existsSync(vueDevPath) || !existsSync(vueProdPath)) {
    throw new Error("Missing workspace vue browser ESM builds in node_modules/vue/dist/");
  }

  mkdirSync(outDir, { recursive: true });

  const [devBuild, prodBuild] = await Promise.all([
    Bun.build({
      entrypoints: [reactEntry],
      minify: false,
      define: { "process.env.NODE_ENV": JSON.stringify("development") },
    }),
    Bun.build({
      entrypoints: [reactEntry],
      minify: true,
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
    }),
  ]);

  if (!devBuild.success || !prodBuild.success) {
    throw new Error("Failed to build local React framework fixtures.");
  }

  const devText = await devBuild.outputs[0]?.text();
  const prodText = await prodBuild.outputs[0]?.text();
  if (!devText || !prodText) {
    throw new Error("Empty build output from React framework fixture.");
  }

  writeFileSync(path.join(outDir, "react-dev.js"), devText, "utf8");
  writeFileSync(path.join(outDir, "react-prod.js"), prodText, "utf8");
}

if (import.meta.main) {
  await setupFrameworkFixtures(REPO_ROOT);
  console.log(`Built offline framework fixtures in ${path.relative(REPO_ROOT, REACT_DIST_DIR)}`);
}
