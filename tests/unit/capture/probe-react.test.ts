import { describe, expect, test } from "bun:test";
import { probeFramework } from "@/capture/probe/index";
import type { ProbeEnvLike } from "@/capture/probe/types";
import { FrameworkContextSchema } from "@/contracts";

function makeFakeEnv(
  el: Record<string, unknown> | null,
  opts: Partial<ProbeEnvLike> = {},
): ProbeEnvLike {
  return {
    doc: {
      querySelector: (sel: string) => {
        if (sel === "#root") return { tagName: "DIV" };
        if (sel === '[data-testid="pay"]') return el;
        return null;
      },
      getElementById: () => null,
      elementFromPoint: () => el,
    },
    win: {
      location: { pathname: "/checkout" },
      ...opts.win,
    },
    nowFn: opts.nowFn ?? (() => 1000),
  };
}

describe("framework probe (React)", () => {
  test("extracts React componentChain, stateKeys, and devtools renderer version within bounds", () => {
    function PayButton() {}
    const MemoCard = { $$typeof: Symbol.for("react.memo"), type: function CheckoutCard() {} };
    const AppShell = { displayName: "AppShell" };

    const targetEl = {
      __reactFiber$abc123: {
        type: "button",
        return: {
          type: PayButton,
          memoizedProps: { children: "Pay", disabled: false, amount: 4200 },
          return: {
            type: MemoCard,
            memoizedProps: { cardId: "c1" },
            return: {
              type: AppShell,
              return: null,
            },
          },
        },
      },
    };

    const ctx = probeFramework("sess-react-1", ['[data-testid="pay"]'], undefined, {
      ...makeFakeEnv(targetEl, {
        win: {
          location: { pathname: "/checkout" },
          __REACT_DEVTOOLS_GLOBAL_HOOK__: {
            renderers: new Map([[1, { version: "19.3.1" }]]),
          },
        },
      }),
    });

    expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
    expect(ctx.status).toBe("detected");
    expect(ctx.framework).toBe("react");
    expect(ctx.frameworkVersion).toBe("19.3.1");
    expect(ctx.componentChain).toEqual(["PayButton", "CheckoutCard", "AppShell"]);
    expect(ctx.stateKeys).toEqual(["disabled", "amount"]);
    expect(ctx.rootSelector).toBe("#root");
  });

  test("degrades silently to unknown on minified production builds without throwing", () => {
    function a() {}
    function Zt() {}
    const targetEl = {
      __reactFiber$prod: {
        type: "button",
        return: {
          type: a,
          memoizedProps: { x: 1 },
          return: {
            type: Zt,
            return: null,
          },
        },
      },
    };

    const ctx = probeFramework(
      "sess-react-prod",
      ['[data-testid="pay"]'],
      undefined,
      makeFakeEnv(targetEl),
    );
    expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
    expect(ctx.status).toBe("unknown");
    expect(ctx.framework).toBe("unknown");
    expect(ctx.componentChain).toEqual([]);
    expect(ctx.rootSelector).toBe("#root");
  });

  test("caps walk at 12 hops, chain at 8, stateKeys at 10, and executes in <= 5 ms p95", () => {
    let head: Record<string, unknown> = { type: "button", return: null };
    let cursor = head;
    for (let i = 0; i < 200; i++) {
      const fn = Object.defineProperty(() => null, "name", { value: `ComponentNode${i}` });
      const props: Record<string, unknown> = {};
      for (let k = 0; k < 15; k++) {
        props[`propKey${k}`] = `val${k}`;
      }
      const next = { type: fn, memoizedProps: props, return: null };
      cursor["return"] = next;
      cursor = next;
    }

    const targetEl = { __reactFiber$deep: head };
    const env = makeFakeEnv(targetEl);

    const timings: number[] = [];
    let lastCtx = probeFramework("sess-bench", ['[data-testid="pay"]'], undefined, env);
    for (let run = 0; run < 30; run++) {
      const t0 = performance.now();
      lastCtx = probeFramework("sess-bench", ['[data-testid="pay"]'], undefined, env);
      timings.push(performance.now() - t0);
    }
    timings.sort((a, b) => a - b);
    const p95 = timings[Math.floor(timings.length * 0.95)] ?? 0;

    expect(p95).toBeLessThanOrEqual(5);
    expect(lastCtx.componentChain.length).toBeLessThanOrEqual(8);
    expect(lastCtx.stateKeys.length).toBeLessThanOrEqual(10);
  });

  test("returns element_not_found when neither selectors nor rect locate an element", () => {
    const ctx = probeFramework(
      "sess-missing",
      ['button "Submit"', "#non-existent"],
      undefined,
      makeFakeEnv(null),
    );
    expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
    expect(ctx.status).toBe("element_not_found");
    expect(ctx.framework).toBe("unknown");
  });
});
