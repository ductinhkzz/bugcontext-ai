import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FIXTURES_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(FIXTURES_DIR, "../../..");

export interface FrameworkServerHandle {
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
}

function listenServer(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr !== "string") {
        resolve(addr.port);
      } else {
        reject(new Error("Failed to bind framework fixture server"));
      }
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

export async function startFrameworkFixtureServer(): Promise<FrameworkServerHandle> {
  const reactDevPath = path.join(FIXTURES_DIR, "react/dist/react-dev.js");
  const reactProdPath = path.join(FIXTURES_DIR, "react/dist/react-prod.js");
  if (!existsSync(reactDevPath) || !existsSync(reactProdPath)) {
    execFileSync("bun", ["run", path.join(REPO_ROOT, "scripts/setup-framework-fixtures.ts")], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
  }

  const reactDevJs = readFileSync(reactDevPath, "utf8");
  const reactProdJs = readFileSync(reactProdPath, "utf8");
  const reactIndexHtml = readFileSync(path.join(FIXTURES_DIR, "react/index.html"), "utf8");
  const vueIndexHtml = readFileSync(path.join(FIXTURES_DIR, "vue3/index.html"), "utf8");
  const nextIndexHtml = readFileSync(path.join(FIXTURES_DIR, "next-app/index.html"), "utf8");
  const vueDevJs = readFileSync(
    path.join(REPO_ROOT, "node_modules/vue/dist/vue.esm-browser.js"),
    "utf8",
  );
  const vueProdJs = readFileSync(
    path.join(REPO_ROOT, "node_modules/vue/dist/vue.esm-browser.prod.js"),
    "utf8",
  );

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");

    if (reqUrl.pathname === "/assets/react-dev.js") {
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
      res.end(reactDevJs);
      return;
    }
    if (reqUrl.pathname === "/assets/react-prod.js") {
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
      res.end(reactProdJs);
      return;
    }
    if (reqUrl.pathname === "/assets/vue-dev.js") {
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
      res.end(vueDevJs);
      return;
    }
    if (reqUrl.pathname === "/assets/vue-prod.js") {
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
      res.end(vueProdJs);
      return;
    }

    if (reqUrl.pathname === "/react-dev") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(reactIndexHtml);
      return;
    }
    if (reqUrl.pathname === "/react-prod") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(reactIndexHtml.replace("/assets/react-dev.js", "/assets/react-prod.js"));
      return;
    }
    if (reqUrl.pathname === "/vue3-dev") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(vueIndexHtml);
      return;
    }
    if (reqUrl.pathname === "/vue3-prod") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Vue 3 Prod Fixture</title></head>
  <body>
    <div id="app" data-v-app></div>
    <script type="module">
      import { createApp, defineComponent, h } from "/assets/vue-prod.js";
      const A = defineComponent({
        render: () => h("button", { id: "target-btn", "data-testid": "btn-framework-vue-prod", type: "button" }, "Pay Prod")
      });
      createApp({ render: () => h(A) }).mount("#app");
    </script>
  </body>
</html>`);
      return;
    }
    if (reqUrl.pathname === "/next-dev") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(nextIndexHtml);
      return;
    }
    if (reqUrl.pathname === "/next-prod") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Next.js Prod Fixture</title></head>
  <body>
    <div id="__next">
      <button id="target-btn" data-testid="btn-framework-next-prod" type="button">Place Order Prod</button>
    </div>
    <script>
      window.next = { version: "15.2.0" };
      window.__NEXT_DATA__ = { page: "/checkout/[orderId]", buildId: "prod-1", query: { orderId: "42", secretToken: "SENTINEL_NEXT_SECRET_555" } };
      const btn = document.getElementById("target-btn");
      function a() {}
      function b() {}
      btn["__reactFiber$next"] = {
        type: "button",
        return: { type: a, memoizedProps: { secretToken: "SENTINEL_NEXT_SECRET_555" }, return: { type: b, memoizedProps: {}, return: null } }
      };
    </script>
  </body>
</html>`);
      return;
    }

    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
  });

  const port = await listenServer(server);
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => closeServer(server),
  };
}
