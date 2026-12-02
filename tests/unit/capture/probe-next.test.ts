import { describe, expect, test } from "bun:test";
import { probeFramework } from "@/capture/probe/index";
import { FrameworkContextSchema } from "@/contracts";

describe("framework probe (Next.js Pages & App Router)", () => {
  test("detects Next.js Pages Router pattern route without query/hash", () => {
    function PostActionButton() {}
    const targetEl = {
      __reactFiber$next: {
        type: PostActionButton,
        memoizedProps: { postId: "42" },
        return: null,
      },
    };

    const ctx = probeFramework("sess-next-pages", ["#btn"], undefined, {
      doc: {
        querySelector: (sel) => {
          if (sel === "#__next") return { tagName: "DIV" };
          if (sel === "#btn") return targetEl;
          return null;
        },
        getElementById: (id) => (id === "__next" ? { tagName: "DIV" } : null),
        elementFromPoint: () => targetEl,
      },
      win: {
        location: { pathname: "/posts/42?token=secret" },
        next: { version: "15.2.0" },
        __NEXT_DATA__: {
          page: "/posts/[id]?debug=1",
          buildId: "b123",
          query: { id: "42", token: "secret_should_never_leak" },
        },
      },
      nowFn: () => 3000,
    });

    expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
    expect(ctx.framework).toBe("react");
    expect(ctx.rootSelector).toBe("#__next");
    expect(ctx.nextjs).toEqual({
      version: "15.2.0",
      router: "pages",
      route: "/posts/[id]",
      routeIsPattern: true,
    });
    expect(JSON.stringify(ctx)).not.toContain("secret_should_never_leak");
  });

  test("detects Next.js App Router via next-route-announcer and strips query from pathname", () => {
    function CheckoutTrigger() {}
    const targetEl = {
      __reactFiber$app: {
        type: CheckoutTrigger,
        memoizedProps: { cartTotal: 100 },
        return: null,
      },
    };

    const ctx = probeFramework("sess-next-app", ["#btn"], undefined, {
      doc: {
        querySelector: (sel) => {
          if (sel === "[data-reactroot]") return { tagName: "DIV" };
          if (sel === "next-route-announcer") return { tagName: "NEXT-ROUTE-ANNOUNCER" };
          if (sel === "#btn") return targetEl;
          return null;
        },
        getElementById: () => null,
        elementFromPoint: () => targetEl,
      },
      win: {
        location: { pathname: "/checkout/confirm?api_key=leak" },
        next: { version: "16.0.0" },
      },
      nowFn: () => 4000,
    });

    expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
    expect(ctx.nextjs).toEqual({
      version: "16.0.0",
      router: "app",
      route: "/checkout/confirm",
      routeIsPattern: false,
    });
  });
});
