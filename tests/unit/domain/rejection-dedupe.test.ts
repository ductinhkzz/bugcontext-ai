import { describe, expect, test } from "bun:test";
import { extractNormalizedRejections, upsertConsoleIssue } from "@/domain/dedupe";

describe("rejection dedupe", () => {
  test("deduplicates repeated unhandledrejections across different IDs/queries with count and <=5 frames", () => {
    let issues = upsertConsoleIssue([], {
      at: 100,
      level: "rejection",
      message: "Request failed for user 12345",
      stackFrames: [
        "at fetchUser (https://app.example.com/src/api.ts?v=1:10:5)",
        "at onClick (https://app.example.com/src/btn.ts:22:3)",
        "at h3 (https://app.example.com/src/c.ts:1:1)",
        "at h4 (https://app.example.com/src/d.ts:1:1)",
        "at h5 (https://app.example.com/src/e.ts:1:1)",
        "at h6 (https://app.example.com/src/f.ts:1:1)",
      ],
      redactionsByClass: {},
      rejection: { name: "TypeError", nonError: false },
    });

    issues = upsertConsoleIssue(issues, {
      at: 500,
      level: "rejection",
      message: "Request failed for user 99999",
      stackFrames: [
        "at fetchUser (https://app.example.com/src/api.ts?v=2:10:5)",
        "at onClick (https://app.example.com/src/btn.ts:22:3)",
        "at h3 (https://app.example.com/src/c.ts:1:1)",
      ],
      redactionsByClass: {},
      rejection: { name: "TypeError", nonError: false },
    });

    expect(issues.length).toBe(1);
    expect(issues[0]?.count).toBe(2);
    expect(issues[0]?.firstAt).toBe(100);
    expect(issues[0]?.lastAt).toBe(500);
    expect(issues[0]?.topFrames.length).toBe(5);
    expect(issues[0]?.rejection).toEqual({ name: "TypeError", nonError: false });

    const rejections = extractNormalizedRejections(issues);
    expect(rejections.length).toBe(1);
    expect(rejections[0]?.frames.length).toBe(5);
    expect(rejections[0]?.count).toBe(2);
  });
});
