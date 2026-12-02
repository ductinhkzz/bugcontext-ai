import type { BoundingRect, ElementRef } from "@/contracts";
import { redactString, type RedactOptions } from "./redact";

export interface SelectorInput {
  readonly tag: string;
  readonly id?: string | undefined;
  readonly name?: string | undefined;
  readonly role?: string | undefined;
  readonly ariaLabel?: string | undefined;
  readonly testId?: string | undefined;
  readonly testAttrName?: "data-testid" | "data-test" | "data-cy" | "data-qa" | undefined;
  readonly visibleText?: string | undefined;
  readonly cssPath?: string | undefined;
  readonly rect?: BoundingRect | undefined;
}

const GENERATED_ID_RE = /\d{3,}|[a-f0-9]{8,}|:r\d+:/i;

function escapeAttrValue(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function isGeneratedId(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed) {
    return true;
  }
  return GENERATED_ID_RE.test(trimmed);
}

export function rankElementCandidates(input: SelectorInput, opts: RedactOptions = {}): ElementRef {
  const tag = input.tag.trim().toLowerCase() || "element";
  const candidates: string[] = [];

  if (input.testId && input.testId.trim()) {
    const attrName = input.testAttrName ?? "data-testid";
    const safeVal = redactString(input.testId.trim(), opts).text;
    candidates.push(`[${attrName}="${escapeAttrValue(safeVal)}"]`);
  }

  if (input.ariaLabel && input.ariaLabel.trim()) {
    const safeLabel = redactString(input.ariaLabel.trim(), opts).text;
    const roleOrTag = input.role?.trim() || tag;
    const prefix =
      input.role && input.role.trim() && input.role.trim() !== tag
        ? `[role="${escapeAttrValue(roleOrTag)}"]`
        : tag;
    candidates.push(`${prefix}[aria-label="${escapeAttrValue(safeLabel)}"]`);
  }

  if (input.id && !isGeneratedId(input.id)) {
    candidates.push(`#${input.id.trim()}`);
  }

  if (input.name && input.name.trim()) {
    const safeName = redactString(input.name.trim(), opts).text;
    candidates.push(`${tag}[name="${escapeAttrValue(safeName)}"]`);
  }

  if (input.visibleText && input.visibleText.trim()) {
    const collapsed = input.visibleText.replace(/\s+/g, " ").trim();
    const redacted = redactString(collapsed, opts).text;
    if (redacted.length > 0 && redacted.length <= 40) {
      candidates.push(`${tag} "${escapeAttrValue(redacted)}"`);
    }
  }

  if (input.cssPath && input.cssPath.trim()) {
    candidates.push(input.cssPath.trim().slice(0, 300));
  }

  const deduped: string[] = [];
  for (const cand of candidates) {
    if (cand && !deduped.includes(cand)) {
      deduped.push(cand.slice(0, 300));
    }
  }

  const primary = deduped[0] ?? tag;
  const fallbacks = deduped.slice(1, 3);

  const accessibleName = input.ariaLabel?.trim()
    ? redactString(input.ariaLabel.trim(), opts).text.slice(0, 120)
    : undefined;

  return {
    primary,
    fallbacks,
    tag: tag.slice(0, 32),
    ...(input.role?.trim() ? { role: input.role.trim().slice(0, 64) } : {}),
    ...(accessibleName ? { accessibleName } : {}),
    ...(input.rect ? { rect: input.rect } : {}),
  };
}
