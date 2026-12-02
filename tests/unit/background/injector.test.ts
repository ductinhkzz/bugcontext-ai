import { describe, expect, test } from "bun:test";
import {
  injectCaptureScripts,
  isRestrictedUrl,
  type ScriptingApiLike,
} from "@/background/injector";

describe("backgroundInjector", () => {
  test("detects restricted URLs cleanly", () => {
    expect(isRestrictedUrl("chrome://settings")).toBe(true);
    expect(isRestrictedUrl("chrome-extension://abc/sidepanel.html")).toBe(true);
    expect(isRestrictedUrl("https://chromewebstore.google.com/detail/foo")).toBe(true);
    expect(isRestrictedUrl("about:blank")).toBe(true);
    expect(isRestrictedUrl("view-source:https://example.com")).toBe(true);
    expect(isRestrictedUrl("")).toBe(true);
    expect(isRestrictedUrl(undefined)).toBe(false);
    expect(isRestrictedUrl("http://localhost:3000/checkout")).toBe(false);
  });

  test("executes 2-step MV3 injection (files then func+args) for MAIN and ISOLATED worlds", async () => {
    const calls: unknown[] = [];
    const scripting: ScriptingApiLike = {
      async executeScript(injection) {
        calls.push(injection);
        return [];
      },
    };

    const res = await injectCaptureScripts({
      tabId: 42,
      sessionId: "sess-1",
      channelToken: "tok_1234567890abcdef",
      maskEmails: true,
      url: "http://localhost:3000",
      scripting,
    });

    expect(res.ok).toBe(true);
    expect(calls.length).toBe(4);
  });

  test("returns RESTRICTED_PAGE when Chrome denies scripting access", async () => {
    const scripting: ScriptingApiLike = {
      async executeScript() {
        throw new Error('Cannot access contents of url "file:///secret.pdf"');
      },
    };

    const res = await injectCaptureScripts({
      tabId: 42,
      sessionId: "sess-1",
      channelToken: "tok_1234567890abcdef",
      maskEmails: true,
      url: "file:///secret.pdf",
      scripting,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("RESTRICTED_PAGE");
    }
  });
});
