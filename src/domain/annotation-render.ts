import type { AnnotationColor, AnnotationDoc, DrawSurface } from "@/contracts";
import { drawPickerHighlight } from "./highlight-draw";
import { pixelateRgba, solidFillRgba, SMALL_REDACT_THRESHOLD_PX } from "./pixelate";

const COLOR_HEX: Record<AnnotationColor, string> = {
  accent: "#1D4ED8",
  danger: "#DC2626",
  warning: "#D97706",
  success: "#16A34A",
  ink: "#0F172A",
};

export interface RenderOpsOptions {
  /** When true (interactive preview overlay), redact ops draw an opaque hatched preview without reading base pixels. */
  readonly previewRedact?: boolean | undefined;
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function renderOps(
  surface: DrawSurface,
  doc: AnnotationDoc,
  opts: RenderOpsOptions = {},
): void {
  const pxPerCss = doc.base.width > 0 ? surface.width / doc.base.width : 1;

  for (const op of doc.ops) {
    surface.save();
    switch (op.type) {
      case "rect": {
        if (op.origin === "picker") {
          drawPickerHighlight(surface, {
            rect: op.rect,
            pxPerCss,
            label: op.label,
            color: COLOR_HEX[op.color],
            lineWidthPx: Math.max(1, op.width * (pxPerCss > 1 ? 1 : 1)),
            withScrim: true,
          });
        } else {
          surface.strokeStyle = COLOR_HEX[op.color];
          surface.lineWidth = Math.max(1, op.width * pxPerCss);
          surface.strokeRect(
            op.rect.x * pxPerCss,
            op.rect.y * pxPerCss,
            op.rect.width * pxPerCss,
            op.rect.height * pxPerCss,
          );
        }
        break;
      }

      case "pen": {
        const first = op.points[0];
        if (!first) break;
        surface.strokeStyle = COLOR_HEX[op.color];
        surface.lineWidth = Math.max(1, op.width * pxPerCss);
        surface.lineCap = "round";
        surface.lineJoin = "round";
        surface.beginPath();
        surface.moveTo(first.x * pxPerCss, first.y * pxPerCss);
        for (let i = 1; i < op.points.length; i++) {
          const pt = op.points[i];
          if (pt) {
            surface.lineTo(pt.x * pxPerCss, pt.y * pxPerCss);
          }
        }
        surface.stroke();
        break;
      }

      case "redact": {
        const rx = clampInt(op.rect.x * pxPerCss, 0, surface.width);
        const ry = clampInt(op.rect.y * pxPerCss, 0, surface.height);
        const rw = clampInt(op.rect.width * pxPerCss, 0, surface.width - rx);
        const rh = clampInt(op.rect.height * pxPerCss, 0, surface.height - ry);
        if (rw <= 0 || rh <= 0) break;

        if (opts.previewRedact) {
          surface.fillStyle = "#0B1020";
          surface.fillRect(rx, ry, rw, rh);
          surface.strokeStyle = "#F59E0B";
          surface.lineWidth = Math.max(1.5, 1.5 * pxPerCss);
          surface.strokeRect(rx, ry, rw, rh);
        } else {
          const img = surface.getImageData(rx, ry, rw, rh);
          if (rw < SMALL_REDACT_THRESHOLD_PX || rh < SMALL_REDACT_THRESHOLD_PX) {
            solidFillRgba(img);
          } else {
            const blockPx = Math.max(12, Math.round(op.blockSize * pxPerCss));
            pixelateRgba(img, blockPx);
          }
          surface.putImageData(img, rx, ry);
        }
        break;
      }

      case "badge": {
        const cx = op.at.x * pxPerCss;
        const cy = op.at.y * pxPerCss;
        const radius = Math.max(10, 12 * pxPerCss);

        surface.fillStyle = COLOR_HEX.danger;
        surface.beginPath();
        surface.arc(cx, cy, radius, 0, Math.PI * 2);
        surface.closePath();
        surface.fill();

        surface.strokeStyle = "#FFFFFF";
        surface.lineWidth = Math.max(2, 2 * pxPerCss);
        surface.beginPath();
        surface.arc(cx, cy, radius, 0, Math.PI * 2);
        surface.closePath();
        surface.stroke();

        surface.fillStyle = "#FFFFFF";
        surface.font = `700 ${Math.round(12 * pxPerCss)}px system-ui, -apple-system, sans-serif`;
        surface.textBaseline = "middle";
        const text = String(op.number);
        const tw = surface.measureText(text).width;
        surface.fillText(text, cx - tw / 2, cy);
        break;
      }
    }
    surface.restore();
  }
}
