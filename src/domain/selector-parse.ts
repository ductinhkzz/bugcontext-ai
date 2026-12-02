import type { ElementRef } from "@/contracts";

export type ParsedSelector =
  | { readonly kind: "testId"; readonly value: string }
  | { readonly kind: "role"; readonly role: string; readonly name: string }
  | { readonly kind: "label"; readonly value: string }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "css"; readonly selector: string };

const TEST_ID_RE = /\[data-testid=(?:"([^"]+)"|'([^']+)')\]/;
const ARIA_LABEL_RE = /\[aria-label=(?:"([^"]+)"|'([^']+)')\]/;
const ROLE_ATTR_RE = /\[role=(?:"([^"]+)"|'([^']+)')\]/;

export function parsePrimarySelector(
  primary: string,
  target?: Pick<ElementRef, "role" | "accessibleName" | "tag">,
): ParsedSelector {
  const testIdMatch = TEST_ID_RE.exec(primary);
  const testId = testIdMatch?.[1] ?? testIdMatch?.[2];
  if (testId) {
    return { kind: "testId", value: testId };
  }

  const ariaMatch = ARIA_LABEL_RE.exec(primary);
  const ariaLabel = ariaMatch?.[1] ?? ariaMatch?.[2];
  const roleAttrMatch = ROLE_ATTR_RE.exec(primary);
  const roleFromAttr = roleAttrMatch?.[1] ?? roleAttrMatch?.[2];

  const effectiveRole = roleFromAttr ?? target?.role;
  const effectiveName = ariaLabel ?? target?.accessibleName;

  if (effectiveRole && effectiveName) {
    return { kind: "role", role: effectiveRole, name: effectiveName };
  }

  if (ariaLabel) {
    return { kind: "label", value: ariaLabel };
  }

  if (target?.accessibleName) {
    return { kind: "text", value: target.accessibleName };
  }

  return { kind: "css", selector: primary };
}
