import { describe, expect, test } from "bun:test";
import { normalizeStack } from "@/domain/stack-normalize";

describe("stackNormalize", () => {
  test("strips origin, query/hash, webpack/vite wrappers, and chunk hashes, capping at 6 frames", () => {
    const stack = [
      "TypeError: Failed to fetch",
      "    at submitOrder (https://app.example.com:8443/assets/main.4f3a9c12.js?t=170000#top:42:17)",
      "    at onClick (webpack-internal:///(app-pages-browser)/./src/components/PayButton.tsx:18:9)",
      "    at HTMLButtonElement.callCallback (https://app.example.com/node_modules/react-dom/cjs/react-dom.development.js:4164:14)",
      "    at chunk-ABCD1234.js?v=999:1:200",
      "    at f1 (https://app.example.com/a.js:1:1)",
      "    at f2 (https://app.example.com/b.js:2:2)",
      "    at f3 (https://app.example.com/c.js:3:3)",
      "    at f4 (https://app.example.com/d.js:4:4)",
      "    at f5 (https://app.example.com/e.js:5:5)",
    ].join("\n");

    const frames = normalizeStack(stack);
    expect(frames.length).toBe(6);
    expect(frames[0]).toBe("at submitOrder (/assets/main.[hash].js:42:17)");
    expect(frames[1]).toBe("at onClick (./src/components/PayButton.tsx:18:9)");
    expect(frames.some((f) => f.includes("react-dom"))).toBe(false);
    expect(frames.some((f) => f.includes("app.example.com"))).toBe(false);
    expect(frames.some((f) => f.includes("?t="))).toBe(false);
  });
});
