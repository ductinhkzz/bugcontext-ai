import { z } from "zod";

export const SessionStateSchema = z.enum(["ARMED", "PAUSED_NEEDS_REARM", "STOPPED"]);
export type SessionState = z.infer<typeof SessionStateSchema>;

export const RedactionClassSchema = z.enum([
  "auth_header",
  "cookie",
  "jwt",
  "bearer",
  "basic_auth",
  "aws_key",
  "github_token",
  "stripe_key",
  "ai_api_key",
  "slack_token",
  "google_api_key",
  "private_key",
  "card_number",
  "secret_field",
  "email",
]);
export type RedactionClass = z.infer<typeof RedactionClassSchema>;

export const RedactionCountsSchema = z.partialRecord(
  RedactionClassSchema,
  z.number().int().nonnegative(),
);
export type RedactionCounts = z.infer<typeof RedactionCountsSchema>;

export const CaptureErrorCodeSchema = z.enum([
  "RESTRICTED_PAGE",
  "INJECTION_FAILED",
  "CROSS_ORIGIN_REVOKED",
  "CAPTURE_GRANT_LOST",
  "CAPTURE_FAILED",
  "QUOTA_EXCEEDED",
  "INVALID_BRIDGE_MESSAGE",
  "BRIDGE_RATE_LIMITED",
  "HOOK_RUNTIME_ERROR",
  "CLIPBOARD_REJECTED",
  "EXPORT_FAILED",
  "STORAGE_CORRUPT",
  "NO_ACTIVE_TAB",
  "ANNOTATION_UNAVAILABLE",
  "ANNOTATION_FLATTEN_FAILED",
  "PROBE_FAILED",
  "SPEC_GENERATION_FAILED",
]);
export type CaptureErrorCode = z.infer<typeof CaptureErrorCodeSchema>;

export const BoundingRectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().nonnegative(),
  height: z.number().finite().nonnegative(),
});
export type BoundingRect = z.infer<typeof BoundingRectSchema>;

export const ViewportSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type Viewport = z.infer<typeof ViewportSchema>;
