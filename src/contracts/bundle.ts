import { z } from "zod";
import { AnnotationDocSchema } from "./annotation";
import { BugBundleV1Schema, CaptureSessionSchema, RedactionReportSchema } from "./domain";
import { FrameworkContextSchema } from "./framework";
import { BUNDLE_SCHEMA_VERSION } from "./version";

export const NormalizedRejectionSchema = z.object({
  fingerprint: z.string().min(1).max(256),
  name: z.string().min(1).max(64),
  nonError: z.boolean(),
  message: z.string().min(1).max(2000),
  frames: z.array(z.string().max(300)).max(5),
  count: z.number().int().positive(),
  firstAt: z.number().int().nonnegative(),
  lastAt: z.number().int().nonnegative(),
});
export type NormalizedRejection = z.infer<typeof NormalizedRejectionSchema>;

/** "strict on write": buildBugBundle output MUST parse with this schema (no stray keys). */
export const BugBundleV11Schema = z.strictObject({
  schemaVersion: z.literal(BUNDLE_SCHEMA_VERSION),
  session: CaptureSessionSchema,
  redaction: RedactionReportSchema,
  generator: z.object({
    name: z.literal("BugContext AI"),
    version: z.string().min(1),
  }),
  framework: FrameworkContextSchema.omit({ sessionId: true }).optional(),
  rejections: z.array(NormalizedRejectionSchema).max(10).optional(),
  annotations: AnnotationDocSchema.optional(),
  playwrightSpec: z.string().max(32_768).optional(),
});
export type BugBundleV11 = z.infer<typeof BugBundleV11Schema>;

/** "passthrough on read": readers branch on schemaVersion; unknown keys in V1 are stripped as in M1. */
export const BugBundleSchema = z.discriminatedUnion("schemaVersion", [
  BugBundleV1Schema,
  BugBundleV11Schema,
]);
export type BugBundle = z.infer<typeof BugBundleSchema>;

export interface BuildBundleOptions {
  readonly version?: string | undefined;
  readonly framework?: z.infer<typeof FrameworkContextSchema> | undefined;
  readonly annotations?: z.infer<typeof AnnotationDocSchema> | undefined;
  readonly playwrightSpec?: string | undefined;
  readonly omitScreenshot?: boolean | undefined;
}
