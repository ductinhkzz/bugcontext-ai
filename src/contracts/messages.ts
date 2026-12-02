import { z } from "zod";
import { BoundingRectSchema, CaptureErrorCodeSchema, ViewportSchema } from "./common";
import {
  ConsoleIssueLevelSchema,
  ElementRefSchema,
  EnvironmentSchema,
  NetworkFailureSchema,
  ReproStepSchema,
} from "./domain";

export const RawConsoleEventSchema = z.object({
  at: z.number().int().nonnegative(),
  level: ConsoleIssueLevelSchema,
  message: z.string().min(1).max(2000),
  stackFrames: z.array(z.string().max(300)).max(12).default([]),
  redactionsByClass: z.record(z.string(), z.number().int().nonnegative()).default({}),
  rejection: z
    .object({
      name: z.string().min(1).max(64),
      nonError: z.boolean(),
      fingerprint: z.string().min(1).max(256).optional(),
    })
    .optional(),
});
export type RawConsoleEvent = z.infer<typeof RawConsoleEventSchema>;

export const RawNavEventSchema = z.object({
  at: z.number().int().nonnegative(),
  url: z.string().min(1).max(2048),
  trigger: z.enum(["pushState", "replaceState", "popstate", "hashchange"]),
});
export type RawNavEvent = z.infer<typeof RawNavEventSchema>;

export const MainBridgePayloadSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("NETWORK_FAILURE"),
    event: NetworkFailureSchema,
    redactionsByClass: z.record(z.string(), z.number().int().nonnegative()).default({}),
  }),
  z.object({
    type: z.literal("CONSOLE_EVENT"),
    event: RawConsoleEventSchema,
  }),
  z.object({
    type: z.literal("NAV_EVENT"),
    event: RawNavEventSchema,
  }),
  z.object({
    type: z.literal("HOOK_ERROR"),
    at: z.number().int().nonnegative(),
    message: z.string().min(1).max(300),
  }),
]);
export type MainBridgePayload = z.infer<typeof MainBridgePayloadSchema>;

export const MainBridgeEnvelopeSchema = z.object({
  __bugcontext: z.literal(true),
  sessionId: z.string().min(1).max(64),
  channelToken: z.string().min(16).max(128),
  payload: MainBridgePayloadSchema,
});
export type MainBridgeEnvelope = z.infer<typeof MainBridgeEnvelopeSchema>;

export const EventBatchSchema = z.object({
  type: z.literal("INGEST_BATCH"),
  sessionId: z.string().min(1).max(64),
  tabEnv: EnvironmentSchema.optional(),
  steps: z.array(ReproStepSchema.omit({ seq: true })).max(100),
  networkFailures: z.array(NetworkFailureSchema).max(50),
  consoleEvents: z.array(RawConsoleEventSchema).max(100),
  hookErrors: z.number().int().nonnegative().default(0),
  invalidBridgeMessages: z.number().int().nonnegative().default(0),
  redactionsByClass: z.record(z.string(), z.number().int().nonnegative()).default({}),
});
export type EventBatch = z.infer<typeof EventBatchSchema>;

export const ContentToBgMessageSchema = z.discriminatedUnion("type", [
  EventBatchSchema,
  z.object({
    type: z.literal("ELEMENT_PICKED"),
    sessionId: z.string().min(1).max(64),
    element: ElementRefSchema,
  }),
  z.object({
    type: z.literal("PICKER_CANCELLED"),
    sessionId: z.string().min(1).max(64),
  }),
]);
export type ContentToBgMessage = z.infer<typeof ContentToBgMessageSchema>;

export const BgToContentMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("START_PICKER") }),
  z.object({ type: z.literal("CANCEL_PICKER") }),
  z.object({ type: z.literal("HIDE_OVERLAY_FOR_CAPTURE") }),
  z.object({ type: z.literal("RESTORE_OVERLAY_AFTER_CAPTURE") }),
  z.object({ type: z.literal("STOP_CAPTURE") }),
]);
export type BgToContentMessage = z.infer<typeof BgToContentMessageSchema>;

export const PanelToBgMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("GET_ACTIVE_TAB_STATUS") }),
  z.object({ type: z.literal("START_ELEMENT_PICKER"), tabId: z.number().int().nonnegative() }),
  z.object({ type: z.literal("CANCEL_ELEMENT_PICKER"), tabId: z.number().int().nonnegative() }),
  z.object({ type: z.literal("CAPTURE_SCREENSHOT"), tabId: z.number().int().nonnegative() }),
  z.object({ type: z.literal("STOP_SESSION"), tabId: z.number().int().nonnegative() }),
  z.object({ type: z.literal("CLEAR_SESSION"), tabId: z.number().int().nonnegative() }),
  z.object({
    type: z.literal("SAVE_SCREENSHOT"),
    tabId: z.number().int().nonnegative(),
    screenshot: z.object({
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
    }),
  }),
]);
export type PanelToBgMessage = z.infer<typeof PanelToBgMessageSchema>;

export const RawCaptureResultSchema = z.object({
  dataUrl: z.string().startsWith("data:image/"),
  viewport: ViewportSchema,
  dpr: z.number().positive(),
  selectedElement: ElementRefSchema.optional(),
});
export type RawCaptureResult = z.infer<typeof RawCaptureResultSchema>;

export const BgResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    activeTabId: z.number().int().nonnegative().optional(),
    restrictedReason: CaptureErrorCodeSchema.optional(),
    capture: RawCaptureResultSchema.optional(),
  }),
  z.object({
    ok: z.literal(false),
    code: CaptureErrorCodeSchema,
    message: z.string().min(1),
  }),
]);
export type BgResponse = z.infer<typeof BgResponseSchema>;
