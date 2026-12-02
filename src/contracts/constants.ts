import type { ExtensionSettings } from "./settings";

export const CORRELATION_HEADER_KEYS = [
  "content-type",
  "x-request-id",
  "x-correlation-id",
  "traceparent",
  "cf-ray",
  "x-amzn-trace-id",
] as const;

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  schemaVersion: 1,
  theme: "system",
  stepLimit: 30,
  tokenBudget: 2000,
  maskEmails: true,
  includeScreenshotDefault: true,
  clearAfterExport: false,
  onboardingDismissed: false,
};

export function unknownToErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "Unknown error";
}
