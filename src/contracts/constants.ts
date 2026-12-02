import type { ExtensionSettings } from "./settings";

export const CORRELATION_HEADER_KEYS = [
  "content-type",
  "x-request-id",
  "x-correlation-id",
  "traceparent",
  "cf-ray",
  "x-amzn-trace-id",
] as const;

export const ANNOTATION_COLORS = ["accent", "danger", "warning", "success", "ink"] as const;
export const MAX_ANNOTATION_OPS = 200;
export const MAX_PEN_POINTS_PER_OP = 1500;
export const MAX_PEN_POINTS_TOTAL = 10_000;
export const MIN_REGION_CSS_PX = 4;
export const MAX_ANNOTATION_RECORD_BYTES = 262_144;
export const MAX_BASE_DATA_URL_CHARS = 4_200_000;

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  schemaVersion: 1,
  theme: "system",
  stepLimit: 30,
  tokenBudget: 2000,
  maskEmails: true,
  includeScreenshotDefault: true,
  clearAfterExport: false,
  onboardingDismissed: false,
  enablePlaywrightExport: false,
  includeFrameworkContext: true,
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
