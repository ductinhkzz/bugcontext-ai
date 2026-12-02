import { describe, expect, test } from "bun:test";
import {
  extractElementDescriptor,
  isSensitiveElement,
  type DomElementLike,
} from "@/capture/isolated/dom-extractor";

function makeEl(overrides: Partial<DomElementLike>): DomElementLike {
  return {
    tagName: "INPUT",
    id: "",
    isContentEditable: false,
    parentElement: null,
    children: [],
    getAttribute: () => null,
    getBoundingClientRect: () => ({ x: 10, y: 20, width: 120, height: 40 }),
    ...overrides,
  };
}

describe("domExtractor", () => {
  test("drops password, hidden, cc-*, one-time-code, and contentEditable targets", () => {
    expect(
      isSensitiveElement(makeEl({ getAttribute: (k) => (k === "type" ? "password" : null) })),
    ).toBe(true);
    expect(
      isSensitiveElement(makeEl({ getAttribute: (k) => (k === "type" ? "hidden" : null) })),
    ).toBe(true);
    expect(
      isSensitiveElement(
        makeEl({ getAttribute: (k) => (k === "autocomplete" ? "cc-number" : null) }),
      ),
    ).toBe(true);
    expect(
      isSensitiveElement(
        makeEl({ getAttribute: (k) => (k === "autocomplete" ? "one-time-code" : null) }),
      ),
    ).toBe(true);
    expect(isSensitiveElement(makeEl({ tagName: "DIV", isContentEditable: true }))).toBe(true);
    expect(
      isSensitiveElement(makeEl({ getAttribute: (k) => (k === "type" ? "email" : null) })),
    ).toBe(false);
  });

  test("extracts ranked selector without reading .value", () => {
    const el = makeEl({
      tagName: "BUTTON",
      innerText: "Place order",
      getAttribute: (k) => (k === "data-testid" ? "submit-order" : null),
    });
    const ref = extractElementDescriptor(el);
    expect(ref.primary).toBe('[data-testid="submit-order"]');
    expect(ref.tag).toBe("button");
    expect(ref.rect?.width).toBe(120);
  });
});
