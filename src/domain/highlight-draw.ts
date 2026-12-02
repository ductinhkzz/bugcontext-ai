import type { BoundingRect, DrawSurface } from "@/contracts";

export const M1_HIGHLIGHT_COLOR = "#1D4ED8";
export const M1_LABEL_TEXT_COLOR = "#FFFFFF";
export const M1_SCRIM_COLOR = "rgba(11, 16, 32, 0.30)";

export type HighlightCanvasSurface = Pick<
  DrawSurface,
  | "width"
  | "height"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "font"
  | "textBaseline"
  | "fillRect"
  | "strokeRect"
  | "measureText"
  | "fillText"
>;

export interface PickerHighlightOptions {
  readonly rect: BoundingRect;
  readonly pxPerCss: number;
  readonly label?: string | undefined;
  readonly color?: string | undefined;
  readonly lineWidthPx?: number | undefined;
  readonly withScrim?: boolean | undefined;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function drawPickerHighlight(
  surface: HighlightCanvasSurface,
  opts: PickerHighlightOptions,
): void {
  const { width, height } = surface;
  const rx = clamp(opts.rect.x * opts.pxPerCss, 0, width);
  const ry = clamp(opts.rect.y * opts.pxPerCss, 0, height);
  const rw = clamp(opts.rect.width * opts.pxPerCss, 0, width - rx);
  const rh = clamp(opts.rect.height * opts.pxPerCss, 0, height - ry);

  if (rw <= 0 || rh <= 0) {
    return;
  }

  const color = opts.color ?? M1_HIGHLIGHT_COLOR;

  if (opts.withScrim !== false) {
    surface.fillStyle = M1_SCRIM_COLOR;
    if (ry > 0) {
      surface.fillRect(0, 0, width, ry);
    }
    if (ry + rh < height) {
      surface.fillRect(0, ry + rh, width, height - (ry + rh));
    }
    if (rx > 0) {
      surface.fillRect(0, ry, rx, rh);
    }
    if (rx + rw < width) {
      surface.fillRect(rx + rw, ry, width - (rx + rw), rh);
    }
  }

  surface.strokeStyle = color;
  surface.lineWidth = opts.lineWidthPx ?? 3;
  surface.strokeRect(rx, ry, rw, rh);

  if (opts.label) {
    const label = opts.label.slice(0, 80);
    surface.font = '600 12px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    surface.textBaseline = "middle";
    const padX = 8;
    const pillH = 22;
    const measured = surface.measureText(label).width;
    const pillW = Math.min(width - 8, Math.ceil(measured) + padX * 2);
    const pillX = clamp(rx, 4, Math.max(4, width - pillW - 4));
    const pillY = ry >= 28 ? ry - 26 : clamp(ry + 4, 4, Math.max(4, height - pillH - 4));

    surface.fillStyle = color;
    surface.fillRect(pillX, pillY, pillW, pillH);

    surface.fillStyle = M1_LABEL_TEXT_COLOR;
    surface.fillText(label, pillX + padX, pillY + pillH / 2);
  }
}
