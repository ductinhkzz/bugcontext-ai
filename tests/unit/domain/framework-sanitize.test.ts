import { describe, expect, test } from "bun:test";
import { sanitizeFrameworkContext } from "@/domain/framework-sanitize";

describe("frameworkSanitize", () => {
  test("redacts PII/secrets in component names, stateKeys, and Next.js routes without values", () => {
    const clean = sanitizeFrameworkContext({
      version: 1,
      sessionId: "s1",
      probedAt: 100,
      status: "detected",
      framework: "react",
      frameworkVersion: "19.3.1",
      componentChain: ["Card(dev@acme.com)", "App"],
      stateKeys: ["authToken", "ghp_1234567890abcdef1234567890abcdef1234"],
      rootSelector: "#__next",
      nextjs: {
        version: "15.2.0",
        router: "pages",
        route: "/orders/[id]?token=secret123",
        routeIsPattern: true,
      },
      redactions: 0,
    });

    expect(clean.componentChain[0]).not.toContain("dev@acme.com");
    expect(clean.stateKeys[1]).not.toContain("ghp_");
    expect(clean.nextjs?.route).toBe("/orders/[id]");
    expect(clean.redactions).toBeGreaterThanOrEqual(2);
  });
});
