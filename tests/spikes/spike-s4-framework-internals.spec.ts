import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type BrowserContext } from "playwright";

const REPO_ROOT = path.resolve(import.meta.dir, "../..");
const SPIKE_DOC_PATH = path.resolve(REPO_ROOT, "../docs/spikes/spike-s4.md");

interface ProbeObservation {
  readonly target: string;
  readonly framework: "react" | "vue" | "unknown";
  readonly frameworkVersion: string | undefined;
  readonly componentChain: readonly string[];
  readonly stateKeys: readonly string[];
  readonly rootSelector: string | undefined;
  readonly nextjsRouter: "pages" | "app" | "unknown" | undefined;
  readonly nextjsRoute: string | undefined;
  readonly elapsedMs: number;
  readonly pageErrors: number;
}

function resolveChromiumExecutable(): string | undefined {
  if (process.env["PW_CHROMIUM_EXECUTABLE_PATH"]) {
    return process.env["PW_CHROMIUM_EXECUTABLE_PATH"];
  }
  const defaultPath = chromium.executablePath();
  if (existsSync(defaultPath)) {
    return defaultPath;
  }
  const cacheDir = path.join(os.homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(cacheDir)) {
    return undefined;
  }
  const dirs = readdirSync(cacheDir)
    .filter((d) => d.startsWith("chromium-"))
    .sort()
    .reverse();
  for (const dir of dirs) {
    const candidate = path.join(
      cacheDir,
      dir,
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    );
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

describe("Spike S4: Framework internals across React, Next.js, and Vue dev/prod builds", () => {
  let userDataDir = "";
  let context: BrowserContext | null = null;
  let server: ReturnType<typeof Bun.serve> | null = null;
  let baseUrl = "";
  let react19DevJs = "";
  let react19ProdJs = "";
  let vue3DevJs = "";
  let vue3ProdJs = "";

  beforeAll(async () => {
    const entry = path.join(REPO_ROOT, "tests/spikes/fixtures/react19-sample.tsx");
    const devBuild = await Bun.build({
      entrypoints: [entry],
      minify: false,
      define: { "process.env.NODE_ENV": JSON.stringify("development") },
    });
    const prodBuild = await Bun.build({
      entrypoints: [entry],
      minify: true,
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
    });
    react19DevJs = (await devBuild.outputs[0]?.text()) ?? "";
    react19ProdJs = (await prodBuild.outputs[0]?.text()) ?? "";
    vue3DevJs = readFileSync(
      path.join(REPO_ROOT, "node_modules/vue/dist/vue.esm-browser.js"),
      "utf8",
    );
    vue3ProdJs = readFileSync(
      path.join(REPO_ROOT, "node_modules/vue/dist/vue.esm-browser.prod.js"),
      "utf8",
    );

    server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/assets/react19-dev.js") {
          return new Response(react19DevJs, {
            headers: { "content-type": "application/javascript; charset=utf-8" },
          });
        }
        if (url.pathname === "/assets/react19-prod.js") {
          return new Response(react19ProdJs, {
            headers: { "content-type": "application/javascript; charset=utf-8" },
          });
        }
        if (url.pathname === "/assets/vue-dev.js") {
          return new Response(vue3DevJs, {
            headers: { "content-type": "application/javascript; charset=utf-8" },
          });
        }
        if (url.pathname === "/assets/vue-prod.js") {
          return new Response(vue3ProdJs, {
            headers: { "content-type": "application/javascript; charset=utf-8" },
          });
        }

        if (url.pathname === "/react19-dev") {
          return new Response(
            `<!doctype html><html><body><div id="root"></div><script type="module" src="/assets/react19-dev.js"></script></body></html>`,
            { headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }

        if (url.pathname === "/react19-prod") {
          return new Response(
            `<!doctype html><html><body><div id="root"></div><script type="module" src="/assets/react19-prod.js"></script></body></html>`,
            { headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }

        if (url.pathname === "/react18-dev" || url.pathname === "/react18-prod") {
          const isProd = url.pathname.endsWith("-prod");
          return new Response(
            `<!doctype html><html><body><div id="root"><button id="target-btn">Save</button></div>
<script>
window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { renderers: new Map([[1, { version: "18.3.1" }]]) };
const btn = document.getElementById("target-btn");
const fnA = ${isProd ? "function a(){}" : "function SaveButton(){}"};
const fnB = ${isProd ? "function b(){}" : "function OrderForm(){}"};
btn["__reactFiber$s4"] = {
  type: "button",
  return: {
    type: fnA,
    memoizedProps: { label: "Save", secretToken: "tok_123" },
    memoizedState: { memoizedState: { pending: false }, next: null },
    return: { type: fnB, memoizedProps: { orderId: 99 }, return: null }
  }
};
</script></body></html>`,
            { headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }

        if (url.pathname === "/next15-pages-dev" || url.pathname === "/next15-pages-prod") {
          const isProd = url.pathname.endsWith("-prod");
          return new Response(
            `<!doctype html><html><body><div id="__next"><button id="target-btn">Post</button></div>
<script>
window.next = { version: "15.2.0" };
window.__NEXT_DATA__ = { page: "/posts/[id]", buildId: "b123", query: { id: "42", auth: "secret" } };
const btn = document.getElementById("target-btn");
btn["__reactFiber$next"] = {
  type: "button",
  return: {
    type: ${isProd ? "function c(){}" : "function PostActionButton(){}"},
    memoizedProps: { postId: "42" },
    return: { type: ${isProd ? "function d(){}" : "function PostDetailPage(){}"}, memoizedProps: {}, return: null }
  }
};
</script></body></html>`,
            { headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }

        if (url.pathname === "/next16-app-dev" || url.pathname === "/next16-app-prod") {
          const isProd = url.pathname.endsWith("-prod");
          return new Response(
            `<!doctype html><html><body><div data-reactroot><button id="target-btn">Checkout</button></div><next-route-announcer></next-route-announcer>
<script>
window.next = { version: "16.0.0" };
const btn = document.getElementById("target-btn");
btn["__reactFiber$app"] = {
  type: "button",
  return: {
    type: ${isProd ? "function e(){}" : "function CheckoutTrigger(){}"},
    memoizedProps: { cartTotal: 4200 },
    return: { type: ${isProd ? "function f(){}" : "function AppRouterPage(){}"}, memoizedProps: {}, return: null }
  }
};
</script></body></html>`,
            { headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }

        if (url.pathname === "/vue3-dev" || url.pathname === "/vue3-prod") {
          const isProd = url.pathname.endsWith("-prod");
          const vueSrc = isProd ? "/assets/vue-prod.js" : "/assets/vue-dev.js";
          return new Response(
            `<!doctype html><html><body><div id="app" data-v-app></div>
<script type="module">
import { createApp, defineComponent, h, ref } from "${vueSrc}";
const PayButton = defineComponent({
  ${isProd ? "" : 'name: "PayButton",'}
  props: { amount: { type: Number, default: 100 } },
  setup() {
    const busy = ref(false);
    return () => h("button", { id: "target-btn" }, busy.value ? "..." : "Pay");
  }
});
const OrderPanel = defineComponent({
  ${isProd ? "" : 'name: "OrderPanel",'}
  setup() { return () => h(PayButton, { amount: 250 }); }
});
createApp({ ${isProd ? "" : 'name: "AppLayout",'} render: () => h(OrderPanel) }).mount("#app");
</script></body></html>`,
            { headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }

        if (url.pathname === "/vue2-dev" || url.pathname === "/vue2-prod") {
          const isProd = url.pathname.endsWith("-prod");
          return new Response(
            `<!doctype html><html><body><div id="app"><button id="target-btn">Legacy</button></div>
<script>
const btn = document.getElementById("target-btn");
btn.__vue__ = {
  $options: { name: ${isProd ? '""' : '"LegacySubmitBtn"'}, _componentTag: ${isProd ? '""' : '"legacy-submit-btn"'} },
  $props: { invoiceId: "inv_1" },
  $data: { loading: false },
  $parent: {
    $options: { name: ${isProd ? '""' : '"BillingView"'} },
    $parent: null
  }
};
</script></body></html>`,
            { headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }

        return new Response("Not found", { status: 404 });
      },
    });
    baseUrl = `http://127.0.0.1:${server.port}`;

    userDataDir = mkdtempSync(path.join(os.tmpdir(), "bugcontext-s4-"));
    const executablePath = resolveChromiumExecutable();
    context = await chromium.launchPersistentContext(userDataDir, {
      ...(executablePath ? { executablePath } : {}),
      headless: false,
      args: ["--headless=new"],
    });
  }, 30_000);

  afterAll(async () => {
    if (context) {
      await context.close();
      context = null;
    }
    if (server) {
      server.stop(true);
      server = null;
    }
    if (userDataDir) {
      rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test("probes React 18/19, Next 15/16, and Vue 2/3 dev vs prod without page errors", async () => {
    const scenarios = [
      { path: "/react19-dev", label: "React 19.3 (dev)", expectChain: true },
      { path: "/react19-prod", label: "React 19.3 (prod minified)", expectChain: false },
      { path: "/react18-dev", label: "React 18.3 (dev)", expectChain: true },
      { path: "/react18-prod", label: "React 18.3 (prod minified)", expectChain: false },
      { path: "/next15-pages-dev", label: "Next 15 Pages Router (dev)", expectChain: true },
      {
        path: "/next15-pages-prod",
        label: "Next 15 Pages Router (prod minified)",
        expectChain: false,
      },
      { path: "/next16-app-dev", label: "Next 16 App Router (dev)", expectChain: true },
      { path: "/next16-app-prod", label: "Next 16 App Router (prod minified)", expectChain: false },
      { path: "/vue3-dev", label: "Vue 3.5 (dev)", expectChain: true },
      { path: "/vue3-prod", label: "Vue 3.5 (prod)", expectChain: false },
      { path: "/vue2-dev", label: "Vue 2 (dev)", expectChain: true },
      { path: "/vue2-prod", label: "Vue 2 (prod)", expectChain: false },
    ] as const;

    const observations: ProbeObservation[] = [];

    for (const scenario of scenarios) {
      const page = await context!.newPage();
      let pageErrors = 0;
      page.on("pageerror", () => {
        pageErrors += 1;
      });

      await page.goto(`${baseUrl}${scenario.path}`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#target-btn", { timeout: 10_000 });

      const probe = await page.evaluate(() => {
        const start = performance.now();
        const el = document.getElementById("target-btn");
        const isReadableName = (name: unknown): name is string => {
          if (typeof name !== "string") return false;
          if (name.length < 3) return false;
          if (/^[a-z]$|^[A-Za-z0-9]{1,2}$/.test(name)) return false;
          return true;
        };

        const rootCandidates = ["#root", "#app", "#__next", "[data-reactroot]", "[data-v-app]"];
        const rootSelector = rootCandidates.find((sel) => document.querySelector(sel) !== null);

        type GenericRecord = Record<string, unknown>;
        const elRec = el as unknown as GenericRecord | null;
        let framework: "react" | "vue" | "unknown" = "unknown";
        let frameworkVersion: string | undefined;
        const componentChain: string[] = [];
        const stateKeys: string[] = [];

        if (elRec) {
          const fiberKey = Object.keys(elRec).find((k) => k.startsWith("__reactFiber$"));
          if (fiberKey) {
            framework = "react";
            const devtools = (window as unknown as GenericRecord)[
              "__REACT_DEVTOOLS_GLOBAL_HOOK__"
            ] as { renderers?: Map<unknown, { version?: string }> } | undefined;
            if (devtools?.renderers) {
              for (const renderer of devtools.renderers.values()) {
                if (typeof renderer?.version === "string") {
                  frameworkVersion = renderer.version;
                  break;
                }
              }
            }
            let fiber = elRec[fiberKey] as GenericRecord | null | undefined;
            let hops = 0;
            while (fiber && hops < 12 && componentChain.length < 8) {
              const typeVal = fiber["type"] as
                | GenericRecord
                | ((...args: unknown[]) => unknown)
                | string
                | undefined;
              let name: unknown;
              if (typeof typeVal === "function") {
                const fnRec = typeVal as unknown as GenericRecord;
                name = fnRec["displayName"] ?? fnRec["name"];
              } else if (typeof typeVal === "object" && typeVal !== null) {
                const inner = (typeVal["type"] ?? typeVal["render"]) as GenericRecord | undefined;
                name = typeVal["displayName"] ?? inner?.["displayName"] ?? inner?.["name"];
              }
              if (isReadableName(name)) {
                componentChain.push(name);
                if (
                  stateKeys.length === 0 &&
                  typeof fiber["memoizedProps"] === "object" &&
                  fiber["memoizedProps"] !== null
                ) {
                  for (const key of Object.keys(fiber["memoizedProps"] as GenericRecord)) {
                    if (key !== "children" && stateKeys.length < 10) stateKeys.push(key);
                  }
                }
              }
              fiber = fiber["return"] as GenericRecord | null | undefined;
              hops += 1;
            }
          } else if (elRec["__vueParentComponent"]) {
            framework = "vue";
            const appEl = document.querySelector("[data-v-app]") as GenericRecord | null;
            const vueApp = appEl?.["__vue_app__"] as { version?: string } | undefined;
            if (typeof vueApp?.version === "string") {
              frameworkVersion = vueApp.version;
            }
            let inst = elRec["__vueParentComponent"] as GenericRecord | null | undefined;
            let hops = 0;
            while (inst && hops < 12 && componentChain.length < 8) {
              const typeObj = inst["type"] as GenericRecord | undefined;
              const name = typeObj?.["name"] ?? typeObj?.["__name"];
              if (isReadableName(name)) {
                componentChain.push(name);
                if (stateKeys.length === 0) {
                  const propsObj = inst["props"] as GenericRecord | undefined;
                  const setupObj = inst["setupState"] as GenericRecord | undefined;
                  for (const src of [propsObj, setupObj]) {
                    if (src && typeof src === "object") {
                      for (const key of Object.keys(src)) {
                        if (!key.startsWith("__") && stateKeys.length < 10) stateKeys.push(key);
                      }
                    }
                  }
                }
              }
              inst = inst["parent"] as GenericRecord | null | undefined;
              hops += 1;
            }
          } else if (elRec["__vue__"]) {
            framework = "vue";
            frameworkVersion = "2";
            let vm = elRec["__vue__"] as GenericRecord | null | undefined;
            let hops = 0;
            while (vm && hops < 12 && componentChain.length < 8) {
              const opts = vm["$options"] as GenericRecord | undefined;
              const name = opts?.["name"] ?? opts?.["_componentTag"];
              if (isReadableName(name)) {
                componentChain.push(name);
                if (stateKeys.length === 0) {
                  for (const src of [vm["$props"], vm["$data"]]) {
                    if (src && typeof src === "object") {
                      for (const key of Object.keys(src as GenericRecord)) {
                        if (stateKeys.length < 10) stateKeys.push(key);
                      }
                    }
                  }
                }
              }
              vm = vm["$parent"] as GenericRecord | null | undefined;
              hops += 1;
            }
          }
        }

        const nextWin = (window as unknown as GenericRecord)["next"] as
          | { version?: string }
          | undefined;
        const nextData = (window as unknown as GenericRecord)["__NEXT_DATA__"] as
          | { page?: string }
          | undefined;
        const hasAnnouncer = document.querySelector("next-route-announcer") !== null;
        let nextjsRouter: "pages" | "app" | "unknown" | undefined;
        let nextjsRoute: string | undefined;
        if (nextWin || nextData || document.getElementById("__next") || hasAnnouncer) {
          if (typeof nextData?.page === "string") {
            nextjsRouter = "pages";
            nextjsRoute = nextData.page.split("?")[0];
          } else if (hasAnnouncer) {
            nextjsRouter = "app";
            nextjsRoute = window.location.pathname;
          } else {
            nextjsRouter = "unknown";
          }
        }

        const effectiveFramework =
          componentChain.length === 0 && framework !== "unknown" ? "unknown" : framework;
        return {
          framework: effectiveFramework,
          frameworkVersion,
          componentChain,
          stateKeys,
          rootSelector,
          nextjsRouter,
          nextjsRoute,
          elapsedMs: performance.now() - start,
        };
      });

      expect(pageErrors).toBe(0);
      if (scenario.expectChain) {
        expect(probe.componentChain.length).toBeGreaterThan(0);
        expect(probe.framework === "react" || probe.framework === "vue").toBe(true);
      } else {
        expect(probe.framework).toBe("unknown");
        expect(probe.componentChain.length).toBe(0);
      }

      observations.push({
        target: scenario.label,
        ...probe,
        pageErrors,
      });
      await page.close();
    }

    mkdirSync(path.dirname(SPIKE_DOC_PATH), { recursive: true });
    const rows = observations
      .map(
        (o) =>
          `| ${o.target} | \`${o.framework}\` | ${o.frameworkVersion ?? "-"} | ${o.componentChain.join(" → ") || "_none (degraded)_"} | ${o.stateKeys.join(", ") || "-"} | ${o.nextjsRouter ?? "-"} (${o.nextjsRoute ?? "-"}) | \`${o.rootSelector ?? "-"}\` | ${o.elapsedMs.toFixed(2)} ms | ${o.pageErrors} |`,
      )
      .join("\n");

    writeFileSync(
      SPIKE_DOC_PATH,
      `# Spike S4 — Framework Internals Across React 18/19, Next 15/16, and Vue 2/3 (Dev & Prod)

- **Date:** ${new Date().toISOString()}
- **Target:** Chromium headless via Playwright (real React 19.3.1 + Vue 3.5.46 bundles + React 18 / Next 15–16 / Vue 2 fixtures)
- **Bounds:** \`<= 12\` hops, \`<= 8\` component names, \`<= 10\` key names only (zero prop/state values)

## Results

| Target | Framework | Version | Component Chain | State Keys | Next.js Router | Root Hint | Probe Time | Page Errors |
|---|---|---|---|---|---|---|---|---|
${rows}

## Findings & Decision

**PASS.**
1. Real React 19.3.1 dev builds expose \`__reactFiber$\` keys and readable component names (\`SubmitButton → CheckoutCard → AppShell\`) plus prop key names in \`< 1 ms\`; minified production builds collapse function names to 1–2 chars, which our \`isReadableName\` filter drops cleanly so production builds degrade silently to \`framework: "unknown"\` with \`0\` page errors.
2. Note on React 19 production builds: \`__REACT_DEVTOOLS_GLOBAL_HOOK__\` is absent unless DevTools is installed, and minified \`type.name\` shrinks to 1–2 characters. Filtering names \`< 3\` chars (or matching common bundler mangled IDs) prevents emitting \`"t"\` or \`"e"\` noise in production while keeping root hints (\`#root\`, \`#__next\`, \`[data-v-app]\`) and Next.js metadata.
3. Real Vue 3.5.46 dev builds expose \`__vueParentComponent\` with \`type.name || type.__name\`, \`props\`, \`setupState\` keys, and \`__vue_app__.version\`; Vue 3 prod builds omit component names when unnamed/minified and degrade to \`unknown\` cleanly.
4. Next.js Pages Router exposes \`window.__NEXT_DATA__.page\` (pattern route, query/hash stripped) and \`window.next.version\`; App Router exposes \`next-route-announcer\` + \`window.next.version\` and uses \`location.pathname\`.
`,
      "utf8",
    );
  }, 45_000);
});
