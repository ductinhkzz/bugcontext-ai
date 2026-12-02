import type { AnnotationOp, BadgeOp, BoundingRect, CssPoint } from "@/contracts";
import { MIN_REGION_CSS_PX } from "@/contracts/constants";

export interface ClientRectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function clientPointToCssPoint(
  clientX: number,
  clientY: number,
  rect: ClientRectLike,
  baseWidth: number,
  baseHeight: number,
): CssPoint {
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: 0, y: 0 };
  }
  const relX = clamp((clientX - rect.left) / rect.width, 0, 1);
  const relY = clamp((clientY - rect.top) / rect.height, 0, 1);
  return {
    x: round1(relX * baseWidth),
    y: round1(relY * baseHeight),
  };
}

export function rectFromPoints(
  start: CssPoint,
  end: CssPoint,
  baseWidth?: number,
  baseHeight?: number,
): BoundingRect | null {
  const minX = Math.min(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxX = Math.max(start.x, end.x);
  const maxY = Math.max(start.y, end.y);

  const clampedMinX = baseWidth !== undefined ? clamp(minX, 0, baseWidth) : minX;
  const clampedMinY = baseHeight !== undefined ? clamp(minY, 0, baseHeight) : minY;
  const clampedMaxX = baseWidth !== undefined ? clamp(maxX, 0, baseWidth) : maxX;
  const clampedMaxY = baseHeight !== undefined ? clamp(maxY, 0, baseHeight) : maxY;

  const width = round1(clampedMaxX - clampedMinX);
  const height = round1(clampedMaxY - clampedMinY);
  if (width < MIN_REGION_CSS_PX || height < MIN_REGION_CSS_PX) {
    return null;
  }

  return {
    x: round1(clampedMinX),
    y: round1(clampedMinY),
    width,
    height,
  };
}

export function findBadgeAtPoint(
  ops: readonly AnnotationOp[],
  pt: CssPoint,
  hitRadiusCss = 18,
): BadgeOp | null {
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i];
    if (op?.type !== "badge") continue;
    if (Math.hypot(pt.x - op.at.x, pt.y - op.at.y) <= hitRadiusCss) {
      return op;
    }
  }
  return null;
}

export function createAnnotationOpId(prefix: string): string {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix}-${suffix}`.slice(0, 32);
}
