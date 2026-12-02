import { z } from "zod";

export const FrameworkKindSchema = z.enum(["react", "vue", "unknown"]);
export type FrameworkKind = z.infer<typeof FrameworkKindSchema>;

export const FrameworkProbeStatusSchema = z.enum([
  "detected",
  "unknown",
  "element_not_found",
  "error",
]);
export type FrameworkProbeStatus = z.infer<typeof FrameworkProbeStatusSchema>;

export const NextjsContextSchema = z.object({
  version: z.string().max(32).optional(),
  router: z.enum(["pages", "app", "unknown"]),
  route: z.string().max(200).optional(),
  routeIsPattern: z.boolean(),
});
export type NextjsContext = z.infer<typeof NextjsContextSchema>;

export const FrameworkContextSchema = z.object({
  version: z.literal(1),
  sessionId: z.string().min(1).max(64),
  probedAt: z.number().int().nonnegative(),
  status: FrameworkProbeStatusSchema,
  framework: FrameworkKindSchema,
  frameworkVersion: z.string().max(32).optional(),
  componentChain: z.array(z.string().min(1).max(64)).max(8).default([]),
  stateKeys: z.array(z.string().min(1).max(64)).max(10).default([]),
  rootSelector: z.string().max(64).optional(),
  nextjs: NextjsContextSchema.optional(),
  redactions: z.number().int().nonnegative().default(0),
});
export type FrameworkContext = z.infer<typeof FrameworkContextSchema>;
