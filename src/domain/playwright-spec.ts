import type { BugBundle, ElementRef, Result } from "@/contracts";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import { countRedactionTotal } from "./redaction-counts";
import { redactString, redactUrl } from "./redact";
import { parsePrimarySelector } from "./selector-parse";

function quote(value: string): string {
  return JSON.stringify(value);
}

function locatorExpr(target: ElementRef): string {
  const cleanPrimary = redactString(target.primary, { maskEmails: true }).text;
  const cleanTarget: ElementRef = {
    ...target,
    primary: cleanPrimary,
    ...(target.accessibleName !== undefined
      ? { accessibleName: redactString(target.accessibleName, { maskEmails: true }).text }
      : {}),
  };
  const parsed = parsePrimarySelector(cleanPrimary, cleanTarget);
  switch (parsed.kind) {
    case "testId":
      return `page.getByTestId(${quote(parsed.value)})`;
    case "role":
      return `page.getByRole(${quote(parsed.role)}, { name: ${quote(parsed.name)} })`;
    case "label":
      return `page.getByLabel(${quote(parsed.value)})`;
    case "text":
      return `page.getByText(${quote(parsed.value)})`;
    case "css":
      return `page.locator(${quote(parsed.selector)})`;
  }
}

function sameOriginPathOnly(rawUrl: string, fallbackOrigin: string): string {
  try {
    const parsed = new URL(rawUrl, fallbackOrigin);
    if (parsed.origin !== fallbackOrigin) {
      return fallbackOrigin;
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return fallbackOrigin;
  }
}

function isSensitiveInput(target: ElementRef): boolean {
  const sig = `${target.primary} ${target.accessibleName ?? ""}`.toLowerCase();
  return /password|passcode|token|secret|cvv|card|ssn|pin|otp/.test(sig);
}

export function toPlaywrightSpec(
  bundle: BugBundle,
  opts: { readonly title?: string | undefined } = {},
): Result<string, BugContextError> {
  const { session } = bundle;
  if (session.steps.length === 0) {
    return err(
      new BugContextError({
        code: "SPEC_GENERATION_FAILED",
        context: "adapter",
        message: "Cannot generate Playwright test without captured repro steps.",
      }),
    );
  }

  const startUrl = sameOriginPathOnly(session.env.url, session.origin);
  const titleText = (opts.title ?? session.env.title) || startUrl;
  const redactedTitle = redactString(titleText, { maskEmails: true }).text.slice(0, 120);

  const lines: string[] = [
    'import { test, expect } from "@playwright/test";',
    "",
    `test(${quote(`repro: ${redactedTitle}`)}, async ({ page }) => {`,
    "  const pageErrors: Error[] = [];",
    '  page.on("pageerror", (error) => {',
    "    pageErrors.push(error);",
    "  });",
    "",
    `  await page.goto(${quote(startUrl)});`,
  ];

  for (const step of session.steps) {
    const loc = locatorExpr(step.target);
    switch (step.kind) {
      case "click":
        lines.push(`  await ${loc}.click();`);
        break;
      case "input":
      case "change": {
        const fillVal = isSensitiveInput(step.target) ? "<redacted>" : "<value>";
        lines.push(`  await ${loc}.fill(${quote(fillVal)});`);
        break;
      }
      case "submit":
        lines.push(`  await ${loc}.press("Enter");`);
        break;
      case "key": {
        const keyName = step.detail?.trim() || "Enter";
        lines.push(`  await ${loc}.press(${quote(keyName)});`);
        break;
      }
      case "navigate": {
        const navTarget = step.detail ? sameOriginPathOnly(step.detail, session.origin) : startUrl;
        lines.push(`  await page.goto(${quote(navTarget)});`);
        break;
      }
    }
  }

  for (const net of session.networkFailures.slice(0, 5)) {
    const cleanNetUrl = redactUrl(net.url.split(/[?#]/)[0] ?? net.url, { maskEmails: true }).url;
    lines.push(`  // Observed: ${net.method} ${cleanNetUrl} -> ${net.status}`);
  }

  lines.push("  expect(pageErrors).toEqual([]);");
  lines.push("});", "");

  const specText = lines.join("\n");
  const selfCheck = redactString(specText, { maskEmails: true });
  if (countRedactionTotal(selfCheck.counts) > 0) {
    return err(
      new BugContextError({
        code: "SPEC_GENERATION_FAILED",
        context: "adapter",
        message: "Playwright spec failed secret self-check and was refused.",
      }),
    );
  }

  return ok(specText);
}
