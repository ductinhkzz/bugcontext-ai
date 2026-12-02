import { describe, expect, test } from "bun:test";
import { FrameworkContextSchema } from "@/contracts";

describe("framework contracts", () => {
  test("accepts valid React + Next.js FrameworkContext and fills defaults", () => {
    const parsed = FrameworkContextSchema.safeParse({
      version: 1,
      sessionId: "sess-1",
      probedAt: 1234,
      status: "detected",
      framework: "react",
      frameworkVersion: "19.3.1",
      componentChain: ["SubmitButton", "CheckoutForm"],
      stateKeys: ["isSubmitting"],
      rootSelector: "#__next",
      nextjs: {
        version: "15.2.0",
        router: "pages",
        route: "/posts/[id]",
        routeIsPattern: true,
      },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.redactions).toBe(0);
    }
  });

  test("rejects component chains > 8 and stateKeys > 10", () => {
    expect(
      FrameworkContextSchema.safeParse({
        version: 1,
        sessionId: "sess-1",
        probedAt: 1,
        status: "detected",
        framework: "vue",
        componentChain: Array.from({ length: 9 }, (_, i) => `Comp${i}`),
      }).success,
    ).toBe(false);

    expect(
      FrameworkContextSchema.safeParse({
        version: 1,
        sessionId: "sess-1",
        probedAt: 1,
        status: "detected",
        framework: "vue",
        stateKeys: Array.from({ length: 11 }, (_, i) => `k${i}`),
      }).success,
    ).toBe(false);
  });
});
