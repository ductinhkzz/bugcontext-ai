import { z } from "zod";
import { BoundingRectSchema } from "./common";
import {
  ANNOTATION_COLORS,
  MAX_ANNOTATION_OPS,
  MAX_ANNOTATION_RECORD_BYTES,
  MAX_BASE_DATA_URL_CHARS,
  MAX_PEN_POINTS_PER_OP,
  MAX_PEN_POINTS_TOTAL,
  MIN_REGION_CSS_PX,
} from "./constants";

export {
  ANNOTATION_COLORS,
  MAX_ANNOTATION_OPS,
  MAX_ANNOTATION_RECORD_BYTES,
  MAX_BASE_DATA_URL_CHARS,
  MAX_PEN_POINTS_PER_OP,
  MAX_PEN_POINTS_TOTAL,
  MIN_REGION_CSS_PX,
};
export const AnnotationColorSchema = z.enum(ANNOTATION_COLORS);
export type AnnotationColor = z.infer<typeof AnnotationColorSchema>;

export const CssPointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export type CssPoint = z.infer<typeof CssPointSchema>;

const OpIdSchema = z.string().min(1).max(32);
const StrokeWidthSchema = z.number().min(1).max(16);
const RegionRectSchema = BoundingRectSchema.refine(
  (r) => r.width >= MIN_REGION_CSS_PX && r.height >= MIN_REGION_CSS_PX,
  { message: `region must be at least ${MIN_REGION_CSS_PX}x${MIN_REGION_CSS_PX} CSS px` },
);

export const PenOpSchema = z.object({
  type: z.literal("pen"),
  id: OpIdSchema,
  color: AnnotationColorSchema,
  width: StrokeWidthSchema,
  points: z.array(CssPointSchema).min(2).max(MAX_PEN_POINTS_PER_OP),
});
export type PenOp = z.infer<typeof PenOpSchema>;

export const RectOpSchema = z.object({
  type: z.literal("rect"),
  id: OpIdSchema,
  color: AnnotationColorSchema,
  width: StrokeWidthSchema,
  rect: RegionRectSchema,
  origin: z.enum(["picker", "user"]),
  label: z.string().min(1).max(300).optional(),
});
export type RectOp = z.infer<typeof RectOpSchema>;

export const RedactOpSchema = z.object({
  type: z.literal("redact"),
  id: OpIdSchema,
  rect: RegionRectSchema,
  blockSize: z.number().int().min(12).max(48).default(12),
});
export type RedactOp = z.infer<typeof RedactOpSchema>;

export const BadgeOpSchema = z.object({
  type: z.literal("badge"),
  id: OpIdSchema,
  number: z.number().int().min(1).max(99),
  at: CssPointSchema,
  linkedStepSeq: z.number().int().positive().optional(),
});
export type BadgeOp = z.infer<typeof BadgeOpSchema>;

export const AnnotationOpSchema = z.discriminatedUnion("type", [
  PenOpSchema,
  RectOpSchema,
  RedactOpSchema,
  BadgeOpSchema,
]);
export type AnnotationOp = z.infer<typeof AnnotationOpSchema>;

export const AnnotationBaseSchema = z.object({
  width: z.number().int().positive().max(16384),
  height: z.number().int().positive().max(16384),
  dpr: z.number().positive().max(8),
});
export type AnnotationBase = z.infer<typeof AnnotationBaseSchema>;

export const AnnotationDocSchema = z
  .object({
    version: z.literal(1),
    base: AnnotationBaseSchema,
    ops: z.array(AnnotationOpSchema).max(MAX_ANNOTATION_OPS),
  })
  .superRefine((doc, ctx) => {
    const ids = new Set<string>();
    const badgeNumbers = new Set<number>();
    let penPoints = 0;
    doc.ops.forEach((op, i) => {
      if (ids.has(op.id)) {
        ctx.addIssue({ code: "custom", path: ["ops", i, "id"], message: "duplicate op id" });
      }
      ids.add(op.id);
      if (op.type === "badge") {
        if (badgeNumbers.has(op.number)) {
          ctx.addIssue({
            code: "custom",
            path: ["ops", i, "number"],
            message: "duplicate badge number",
          });
        }
        badgeNumbers.add(op.number);
      }
      if (op.type === "pen") {
        penPoints += op.points.length;
      }
    });
    if (penPoints > MAX_PEN_POINTS_TOTAL) {
      ctx.addIssue({ code: "custom", path: ["ops"], message: "too many pen points" });
    }
  });
export type AnnotationDoc = z.infer<typeof AnnotationDocSchema>;

/** Persisted in storage.session under `annotation:<tabId>`. */
export const AnnotationRecordSchema = z.object({
  sessionId: z.string().min(1).max(64),
  doc: AnnotationDocSchema,
  /** stableHash(JSON.stringify(doc)) at the last successful flatten + SAVE_SCREENSHOT; null = never flattened. */
  flattenedHash: z.string().min(1).max(32).nullable(),
  /** true once a redact-bearing doc was exported: base is dropped and the doc is read-only (INV-M2-5). */
  locked: z.boolean().default(false),
  updatedAt: z.number().int().nonnegative(),
});
export type AnnotationRecord = z.infer<typeof AnnotationRecordSchema>;

/** Persisted in storage.session under `shotbase:<tabId>`. Never serialized into bundle, zip or clipboard. */
export const ScreenshotBaseSchema = z.object({
  sessionId: z.string().min(1).max(64),
  dataUrl: z.string().startsWith("data:image/").max(MAX_BASE_DATA_URL_CHARS),
  mimeType: z.enum(["image/png", "image/webp"]),
  width: z.number().int().positive().max(1920),
  height: z.number().int().positive().max(16384),
  cssWidth: z.number().int().positive(),
  cssHeight: z.number().int().positive(),
  dpr: z.number().positive(),
  capturedAt: z.number().int().nonnegative(),
});
export type ScreenshotBase = z.infer<typeof ScreenshotBaseSchema>;
