import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FIXTURE_DIR = path.dirname(fileURLToPath(import.meta.url));

export interface BugAppServerHandle {
  readonly primaryUrl: string;
  readonly crossOriginUrl: string;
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
        reject(new Error("Failed to bind fixture server"));
      }
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

export async function startBugAppServers(): Promise<BugAppServerHandle> {
  const indexHtml = readFileSync(path.join(FIXTURE_DIR, "index.html"), "utf8");
  const appJs = readFileSync(path.join(FIXTURE_DIR, "app.js"), "utf8");

  const primaryServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");

    if (reqUrl.pathname === "/app.js") {
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
      res.end(appJs);
      return;
    }

    if (reqUrl.pathname === "/api/checkout") {
      res.writeHead(500, {
        "content-type": "application/json",
        "x-request-id": "req_fixture_500",
        "x-correlation-id": "corr_checkout_001",
      });
      res.end(
        JSON.stringify({
          error: "Payment failed",
          client_secret: "secret_fixture_client_12345",
          stripeKey: "sk_live_51BugContextFixtureSecretKey1234",
        }),
      );
      return;
    }

    if (reqUrl.pathname === "/same-origin-next") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><html><head><title>Same-Origin Next</title></head><body><h1>Same Origin Page</h1><button data-testid="btn-next">Next Action</button></body></html>`,
      );
      return;
    }

    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(indexHtml);
  });

  const crossOriginServer = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      `<!doctype html><html><head><title>Cross-Origin Site</title></head><body><h1>External Origin</h1></body></html>`,
    );
  });

  const [primaryPort, crossPort] = await Promise.all([
    listenServer(primaryServer),
    listenServer(crossOriginServer),
  ]);

  return {
    primaryUrl: `http://127.0.0.1:${primaryPort}`,
    crossOriginUrl: `http://localhost:${crossPort}`,
    close: async () => {
      await Promise.all([closeServer(primaryServer), closeServer(crossOriginServer)]);
    },
  };
}
