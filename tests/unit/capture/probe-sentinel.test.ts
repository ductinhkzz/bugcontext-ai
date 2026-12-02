import { describe, expect, test } from "bun:test";
import { probeFramework } from "@/capture/probe/index";
import { FrameworkContextSchema } from "@/contracts";
import { parseFrameworkContext } from "@/contracts/runtime-validators-extras";

const SENTINEL_VALUES = [
  "SENTINEL_REACT_PROP_VAL_001",
  "SENTINEL_REACT_STATE_VAL_002",
  "SENTINEL_VUE3_PROP_VAL_003",
  "SENTINEL_VUE3_SETUP_VAL_004",
  "SENTINEL_VUE2_DATA_VAL_005",
  "SENTINEL_NEXT_QUERY_VAL_006",
  "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzZW50aW5lbCI6dHJ1ZX0.signature123",
] as const;

describe("framework probe privacy sentinel (names & key names only)", () => {
  test("never leaks any prop, state, or query value and never calls postMessage", () => {
    let postMessageCalls = 0;

    function CheckoutButton() {}
    const reactEl = {
      __reactFiber$sentinel: {
        type: CheckoutButton,
        memoizedProps: {
          apiToken: SENTINEL_VALUES[0],
          authHeader: SENTINEL_VALUES[6],
        },
        memoizedState: {
          memoizedState: SENTINEL_VALUES[1],
          next: null,
        },
        return: null,
      },
    };

    const vue3El = {
      __vueParentComponent: {
        type: { name: "VuePayButton" },
        props: { secretKey: SENTINEL_VALUES[2] },
        setupState: { sessionToken: SENTINEL_VALUES[3] },
        parent: null,
      },
    };

    const vue2El = {
      __vue__: {
        $options: { name: "LegacyForm" },
        $props: { token: SENTINEL_VALUES[4] },
        $data: { authCode: SENTINEL_VALUES[6] },
        $parent: null,
      },
    };

    for (const target of [reactEl, vue3El, vue2El]) {
      const ctx = probeFramework("sess-sentinel", ["#target"], undefined, {
        doc: {
          querySelector: (sel) => (sel === "#target" ? target : null),
          getElementById: () => null,
          elementFromPoint: () => target,
        },
        win: {
          location: { pathname: "/pay" },
          postMessage: () => {
            postMessageCalls += 1;
          },
          __NEXT_DATA__: {
            page: "/pay/[id]",
            query: { secret: SENTINEL_VALUES[5] },
            props: { pageProps: { token: SENTINEL_VALUES[6] } },
          },
        },
        nowFn: () => 5000,
      });

      expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
      expect(parseFrameworkContext(ctx, "sess-sentinel")).not.toBeNull();
      const serialized = JSON.stringify(ctx);
      for (const sentinel of SENTINEL_VALUES) {
        expect(serialized).not.toContain(sentinel);
      }
      expect(ctx.stateKeys.length).toBeGreaterThan(0);
    }

    expect(postMessageCalls).toBe(0);
  });
});
