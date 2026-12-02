import { z } from "zod";
import { CaptureErrorCodeSchema } from "./common";
export { unknownToErrorMessage } from "./constants";
export { BugContextError, err, ok, type Result } from "./runtime-errors";

export const DiagnosticsEntrySchema = z.object({
  at: z.number().int().nonnegative(),
  code: CaptureErrorCodeSchema,
  context: z.enum(["background", "main-world", "isolated", "sidepanel", "adapter"]),
  message: z.string().min(1).max(400),
  recoverable: z.boolean(),
});
export type DiagnosticsEntry = z.infer<typeof DiagnosticsEntrySchema>;
