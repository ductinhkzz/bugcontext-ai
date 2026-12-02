import { describe, expect, test } from "bun:test";
import { parsePrimarySelector } from "@/domain/selector-parse";

describe("selectorParse", () => {
  test("ranks testId > role+name > aria-label > text > css", () => {
    expect(parsePrimarySelector('[data-testid="checkout-btn"]')).toEqual({
      kind: "testId",
      value: "checkout-btn",
    });

    expect(parsePrimarySelector('[aria-label="Pay now"][role="button"]')).toEqual({
      kind: "role",
      role: "button",
      name: "Pay now",
    });

    expect(
      parsePrimarySelector("button.primary", {
        role: "button",
        accessibleName: "Save",
        tag: "button",
      }),
    ).toEqual({
      kind: "role",
      role: "button",
      name: "Save",
    });

    expect(parsePrimarySelector('[aria-label="Search"]')).toEqual({
      kind: "label",
      value: "Search",
    });

    expect(parsePrimarySelector("div > button.submit")).toEqual({
      kind: "css",
      selector: "div > button.submit",
    });
  });
});
