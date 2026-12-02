import { describe, expect, test } from "bun:test";
import { probeFramework } from "@/capture/probe/index";
import type { ProbeEnvLike } from "@/capture/probe/types";
import { FrameworkContextSchema } from "@/contracts";

function makeVueEnv(el: Record<string, unknown>, hasDataVApp = true): ProbeEnvLike {
  return {
    doc: {
      querySelector: (sel: string) => {
        if (sel === "#app") return { tagName: "DIV" };
        if (sel === "[data-v-app]" && hasDataVApp) {
          return { __vue_app__: { version: "3.5.46" } };
        }
        if (sel === "#target-btn") return el;
        return null;
      },
      getElementById: () => null,
      elementFromPoint: () => el,
    },
    win: { location: { pathname: "/" } },
    nowFn: () => 2000,
  };
}

describe("framework probe (Vue 2 & Vue 3)", () => {
  test("extracts Vue 3 __vueParentComponent chain, version, and props/setupState keys", () => {
    const targetEl = {
      __vueParentComponent: {
        type: { name: "PayButton" },
        props: { amount: 250, currency: "USD" },
        setupState: { isLoading: false, __v_skip: true },
        parent: {
          type: { __name: "OrderPanel" },
          parent: {
            type: { name: "AppLayout" },
            parent: null,
          },
        },
      },
    };

    const ctx = probeFramework("sess-vue3", ["#target-btn"], undefined, makeVueEnv(targetEl, true));
    expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
    expect(ctx.status).toBe("detected");
    expect(ctx.framework).toBe("vue");
    expect(ctx.frameworkVersion).toBe("3.5.46");
    expect(ctx.componentChain).toEqual(["PayButton", "OrderPanel", "AppLayout"]);
    expect(ctx.stateKeys).toEqual(["amount", "currency", "isLoading"]);
    expect(ctx.rootSelector).toBe("#app");
  });

  test("extracts Vue 2 __vue__ chain and $props/$data key names", () => {
    const targetEl = {
      __vue__: {
        $options: { name: "LegacySubmitBtn" },
        $props: { invoiceId: "inv_1" },
        $data: { submitting: false },
        $parent: {
          $options: { _componentTag: "BillingView" },
          $parent: null,
        },
      },
    };

    const ctx = probeFramework(
      "sess-vue2",
      ["#target-btn"],
      undefined,
      makeVueEnv(targetEl, false),
    );
    expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
    expect(ctx.status).toBe("detected");
    expect(ctx.framework).toBe("vue");
    expect(ctx.frameworkVersion).toBe("2");
    expect(ctx.componentChain).toEqual(["LegacySubmitBtn", "BillingView"]);
    expect(ctx.stateKeys).toEqual(["invoiceId", "submitting"]);
  });

  test("degrades cleanly to unknown on unnamed/minified Vue production builds", () => {
    const targetEl = {
      __vueParentComponent: {
        type: { name: "a" },
        props: { secret: "x" },
        parent: null,
      },
    };

    const ctx = probeFramework(
      "sess-vue-prod",
      ["#target-btn"],
      undefined,
      makeVueEnv(targetEl, true),
    );
    expect(FrameworkContextSchema.safeParse(ctx).success).toBe(true);
    expect(ctx.status).toBe("unknown");
    expect(ctx.framework).toBe("unknown");
    expect(ctx.componentChain).toEqual([]);
  });
});
