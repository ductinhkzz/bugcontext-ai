import type { BoundingRect, ElementRef } from "@/contracts";
import { isGeneratedId, rankElementCandidates } from "@/domain/selector";

export interface DomElementLike {
  readonly tagName: string;
  readonly id: string;
  readonly isContentEditable?: boolean | undefined;
  readonly innerText?: string | undefined;
  readonly textContent?: string | null | undefined;
  readonly parentElement: DomElementLike | null;
  readonly children: ArrayLike<DomElementLike>;
  getAttribute: (name: string) => string | null;
  getBoundingClientRect: () => {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

const TEST_ATTRS = ["data-testid", "data-test", "data-cy", "data-qa"] as const;
const SENSITIVE_AUTOCOMPLETE_RE = /^(cc-|one-time-code)/i;
const VALUE_BEARING_TAGS = new Set(["input", "textarea", "select"]);

export function isSensitiveElement(el: DomElementLike): boolean {
  let curr: DomElementLike | null = el;
  let depth = 0;

  while (curr && depth < 6) {
    if (curr.isContentEditable === true) {
      return true;
    }
    const contentEditableAttr = curr.getAttribute("contenteditable");
    if (contentEditableAttr !== null && contentEditableAttr.toLowerCase() !== "false") {
      return true;
    }
    if (curr.getAttribute("data-bugcontext-ignore") === "true") {
      return true;
    }

    if (depth === 0) {
      const typeAttr = (curr.getAttribute("type") ?? "").trim().toLowerCase();
      if (typeAttr === "password" || typeAttr === "hidden") {
        return true;
      }
      const autocompleteAttr = (curr.getAttribute("autocomplete") ?? "").trim();
      if (autocompleteAttr && SENSITIVE_AUTOCOMPLETE_RE.test(autocompleteAttr)) {
        return true;
      }
    }

    curr = curr.parentElement;
    depth += 1;
  }

  return false;
}

function buildShortCssPath(el: DomElementLike): string {
  const segments: string[] = [];
  let curr: DomElementLike | null = el;

  while (curr && segments.length < 4) {
    const tag = curr.tagName.trim().toLowerCase() || "div";
    if (tag === "html" || tag === "body") {
      break;
    }

    if (curr.id && !isGeneratedId(curr.id)) {
      segments.unshift(`#${curr.id.trim()}`);
      break;
    }

    let nthSegment = tag;
    const parent: DomElementLike | null = curr.parentElement;
    if (parent) {
      let sameTagCount = 0;
      let myIndex = 1;
      for (let i = 0; i < parent.children.length; i++) {
        const sibling = parent.children[i];
        if (!sibling) continue;
        if (sibling.tagName.toLowerCase() === curr.tagName.toLowerCase()) {
          sameTagCount += 1;
          if (sibling === curr) {
            myIndex = sameTagCount;
          }
        }
      }
      if (sameTagCount > 1) {
        nthSegment = `${tag}:nth-of-type(${myIndex})`;
      }
    }

    segments.unshift(nthSegment);
    curr = parent;
  }

  return segments.join(" > ");
}

function toSafeBoundingRect(raw: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}): BoundingRect | undefined {
  if (
    !Number.isFinite(raw.x) ||
    !Number.isFinite(raw.y) ||
    !Number.isFinite(raw.width) ||
    !Number.isFinite(raw.height)
  ) {
    return undefined;
  }
  return {
    x: raw.x,
    y: raw.y,
    width: Math.max(0, raw.width),
    height: Math.max(0, raw.height),
  };
}

export function extractElementDescriptor(
  el: DomElementLike,
  opts: { readonly maskEmails?: boolean | undefined } = {},
): ElementRef {
  const tag = el.tagName.trim().toLowerCase() || "element";

  let testId: string | undefined;
  let testAttrName: (typeof TEST_ATTRS)[number] | undefined;
  for (const attr of TEST_ATTRS) {
    const val = el.getAttribute(attr);
    if (val && val.trim()) {
      testId = val.trim();
      testAttrName = attr;
      break;
    }
  }

  const ariaLabel = el.getAttribute("aria-label") ?? undefined;
  const role = el.getAttribute("role") ?? undefined;
  const name = el.getAttribute("name") ?? undefined;
  const id = el.id || undefined;

  let visibleText: string | undefined;
  if (!VALUE_BEARING_TAGS.has(tag)) {
    const rawText = el.innerText ?? el.textContent ?? "";
    const trimmed = rawText.replace(/\s+/g, " ").trim();
    if (trimmed && trimmed.length <= 80) {
      visibleText = trimmed;
    }
  }

  const cssPath = buildShortCssPath(el);
  const rect = toSafeBoundingRect(el.getBoundingClientRect());

  return rankElementCandidates(
    {
      tag,
      id,
      name,
      role,
      ariaLabel,
      testId,
      testAttrName,
      visibleText,
      cssPath,
      rect,
    },
    { maskEmails: opts.maskEmails ?? true },
  );
}
