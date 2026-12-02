import { z } from "zod";
import {
  BoundingRectSchema,
  RedactionClassSchema,
  SessionStateSchema,
  ViewportSchema,
} from "./common";
import { CORRELATION_HEADER_KEYS } from "./constants";
import { DiagnosticsEntrySchema } from "./errors";
export { CORRELATION_HEADER_KEYS };

export const ElementRefSchema = z.object({
  primary: z.string().min(1).max(300),
  fallbacks: z.array(z.string().min(1).max(300)).max(2).default([]),
  role: z.string().max(64).optional(),
  accessibleName: z.string().max(120).optional(),
  tag: z.string().min(1).max(32),
  rect: BoundingRectSchema.optional(),
});
export type ElementRef = z.infer<typeof ElementRefSchema>;

export const ReproStepKindSchema = z.enum([
  "click",
  "input",
  "change",
  "submit",
  "key",
  "navigate",
]);
export type ReproStepKind = z.infer<typeof ReproStepKindSchema>;

export const ReproStepSchema = z.object({
  seq: z.number().int().positive(),
  at: z.number().int().nonnegative(),
  kind: ReproStepKindSchema,
  target: ElementRefSchema,
  detail: z.string().max(160).optional(),
  repeatCount: z.number().int().positive().default(1),
});
export type ReproStep = z.infer<typeof ReproStepSchema>;

export const NetworkFailureSourceSchema = z.enum(["live", "backfill"]);
export const NetworkFailureKindSchema = z.enum(["http_error", "network_error", "aborted"]);
export const BodyOmittedReasonSchema = z.enum(["binary", "too_large", "unreadable", "backfill"]);

export const NetworkFailureSchema = z.object({
  id: z.string().min(1).max(64),
  at: z.number().int().nonnegative(),
  source: NetworkFailureSourceSchema,
  method: z.string().min(1).max(16),
  url: z.string().min(1).max(2048),
  status: z.number().int().min(0).max(599),
  statusText: z.string().max(128).optional(),
  durationMs: z.number().nonnegative(),
  kind: NetworkFailureKindSchema,
  requestHeaderNames: z.array(z.string().max(64)).max(32).default([]),
  requestBody: z.string().max(2048).optional(),
  responseBody: z.string().max(4096).optional(),
  correlation: z.record(z.string(), z.string().max(256)).default({}),
  bodyOmitted: BodyOmittedReasonSchema.optional(),
  redactions: z.number().int().nonnegative().default(0),
});
export type NetworkFailure = z.infer<typeof NetworkFailureSchema>;

export const ConsoleIssueLevelSchema = z.enum(["error", "warn", "uncaught", "rejection"]);
export type ConsoleIssueLevel = z.infer<typeof ConsoleIssueLevelSchema>;

export const ConsoleIssueSchema = z.object({
  fingerprint: z.string().min(1).max(256),
  level: ConsoleIssueLevelSchema,
  message: z.string().min(1).max(2000),
  topFrames: z.array(z.string().max(300)).max(5).default([]),
  count: z.number().int().positive(),
  firstAt: z.number().int().nonnegative(),
  lastAt: z.number().int().nonnegative(),
  redactions: z.number().int().nonnegative().default(0),
  rejection: z
    .object({
      name: z.string().min(1).max(64),
      nonError: z.boolean(),
    })
    .optional(),
});
export type ConsoleIssue = z.infer<typeof ConsoleIssueSchema>;

export const AnnotatedScreenshotSchema = z.object({
  pngDataUrl: z.string().startsWith("data:image/"),
  mimeType: z.enum(["image/png", "image/webp"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  dpr: z.number().positive(),
  capturedAt: z.number().int().nonnegative(),
  highlight: z
    .object({
      rect: BoundingRectSchema,
      label: z.string().min(1).max(300),
    })
    .optional(),
});
export type AnnotatedScreenshot = z.infer<typeof AnnotatedScreenshotSchema>;

export const EnvironmentSchema = z.object({
  url: z.string().min(1).max(2048),
  title: z.string().max(512),
  userAgent: z.string().max(512),
  viewport: ViewportSchema,
  dpr: z.number().positive(),
  locale: z.string().max(32),
  timezone: z.string().max(64),
  colorScheme: z.enum(["light", "dark", "no-preference"]),
  capturedAt: z.string().min(1),
  iframesCaptured: z.literal(false),
});
export type Environment = z.infer<typeof EnvironmentSchema>;

export const RedactionReportSchema = z.object({
  totals: z.number().int().nonnegative(),
  byClass: z.partialRecord(RedactionClassSchema, z.number().int().nonnegative()),
});
export type RedactionReport = z.infer<typeof RedactionReportSchema>;

export const SessionHealthSchema = z.object({
  eventsCaptured: z.number().int().nonnegative().default(0),
  eventsDropped: z.number().int().nonnegative().default(0),
  hookErrors: z.number().int().nonnegative().default(0),
  invalidBridgeMessages: z.number().int().nonnegative().default(0),
  injectionFailures: z.number().int().nonnegative().default(0),
  quotaEvictions: z.number().int().nonnegative().default(0),
  redactionsByClass: z
    .partialRecord(RedactionClassSchema, z.number().int().nonnegative())
    .default({}),
  recentErrors: z.array(DiagnosticsEntrySchema).max(20).default([]),
});
export type SessionHealth = z.infer<typeof SessionHealthSchema>;

export const CaptureSessionSchema = z.object({
  sessionId: z.string().min(1).max(64),
  tabId: z.number().int().nonnegative(),
  origin: z.string().min(1).max(512),
  state: SessionStateSchema,
  startedAt: z.number().int().nonnegative(),
  lastActivityAt: z.number().int().nonnegative(),
  nextSeq: z.number().int().positive().default(1),
  env: EnvironmentSchema,
  selectedElement: ElementRefSchema.optional(),
  steps: z.array(ReproStepSchema),
  networkFailures: z.array(NetworkFailureSchema),
  consoleIssues: z.array(ConsoleIssueSchema),
  screenshot: AnnotatedScreenshotSchema.optional(),
  health: SessionHealthSchema,
});
export type CaptureSession = z.infer<typeof CaptureSessionSchema>;

export const BugBundleV1Schema = z.object({
  schemaVersion: z.literal(1),
  session: CaptureSessionSchema,
  redaction: RedactionReportSchema,
  generator: z.object({
    name: z.literal("BugContext AI"),
    version: z.string().min(1),
  }),
});
export type BugBundleV1 = z.infer<typeof BugBundleV1Schema>;

export const TrimSummarySchema = z.object({
  stepsDropped: z.number().int().nonnegative(),
  networkDropped: z.number().int().nonnegative(),
  networkBodiesTrimmed: z.number().int().nonnegative(),
  consoleDropped: z.number().int().nonnegative(),
  consoleFramesTrimmed: z.number().int().nonnegative(),
});
export type TrimSummary = z.infer<typeof TrimSummarySchema>;

export const PromptDocumentSchema = z.object({
  markdown: z.string(),
  estimatedTokens: z.number().int().nonnegative(),
  budgetTokens: z.number().int().positive(),
  overBudget: z.boolean(),
  truncated: TrimSummarySchema,
  redaction: RedactionReportSchema,
});
export type PromptDocument = z.infer<typeof PromptDocumentSchema>;
