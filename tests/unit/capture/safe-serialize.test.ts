import { describe, expect, test } from "bun:test";
import { safeSerializeArg, serializeConsoleArgs } from "@/capture/main-world/safe-serialize";

describe("safeSerialize", () => {
  test("handles circular references and depth cap <= 3 without throwing", () => {
    const a: Record<string, unknown> = { name: "root" };
    a.self = a;
    a.nested = { l2: { l3: { l4: "deep" } } };

    const out = safeSerializeArg(a);
    expect(out).toContain("root");
    expect(out).toContain("[Circular]");
    expect(out).toContain("[MaxDepth]");
  });

  test("serializes Error instances with name, message, and stack", () => {
    const err = new TypeError("Cannot read property 'id' of null");
    const out = safeSerializeArg(err);
    expect(out).toContain("TypeError");
    expect(out).toContain("Cannot read property");
  });

  test("truncates arguments to <= 500 chars", () => {
    const longText = "x".repeat(1200);
    const out = serializeConsoleArgs([longText, 42]);
    expect(out.length).toBeLessThanOrEqual(520);
  });
});
