import type { DrawSurface, RgbaImage } from "@/contracts";

export type CanvasContext2DLike = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Wraps a browser 2D canvas context into the pure `DrawSurface` seam (lazy annotator chunk only).
 */
export function createDomSurface(
  ctx: CanvasContext2DLike,
  width = ctx.canvas.width,
  height = ctx.canvas.height,
): DrawSurface {
  return {
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    get fillStyle() {
      return typeof ctx.fillStyle === "string" ? ctx.fillStyle : "#000000";
    },
    set fillStyle(val: string) {
      ctx.fillStyle = val;
    },
    get strokeStyle() {
      return typeof ctx.strokeStyle === "string" ? ctx.strokeStyle : "#000000";
    },
    set strokeStyle(val: string) {
      ctx.strokeStyle = val;
    },
    get lineWidth() {
      return ctx.lineWidth;
    },
    set lineWidth(val: number) {
      ctx.lineWidth = val;
    },
    get lineCap() {
      return ctx.lineCap;
    },
    set lineCap(val: "butt" | "round" | "square") {
      ctx.lineCap = val;
    },
    get lineJoin() {
      return ctx.lineJoin;
    },
    set lineJoin(val: "miter" | "round" | "bevel") {
      ctx.lineJoin = val;
    },
    get globalAlpha() {
      return ctx.globalAlpha;
    },
    set globalAlpha(val: number) {
      ctx.globalAlpha = val;
    },
    get font() {
      return ctx.font;
    },
    set font(val: string) {
      ctx.font = val;
    },
    get textBaseline() {
      const tb = ctx.textBaseline;
      if (tb === "top" || tb === "middle" || tb === "alphabetic" || tb === "bottom") {
        return tb;
      }
      return "alphabetic";
    },
    set textBaseline(val: "top" | "middle" | "alphabetic" | "bottom") {
      ctx.textBaseline = val;
    },
    save: () => ctx.save(),
    restore: () => ctx.restore(),
    beginPath: () => ctx.beginPath(),
    moveTo: (x, y) => ctx.moveTo(x, y),
    lineTo: (x, y) => ctx.lineTo(x, y),
    arc: (x, y, radius, startAngle, endAngle) => ctx.arc(x, y, radius, startAngle, endAngle),
    closePath: () => ctx.closePath(),
    stroke: () => ctx.stroke(),
    fill: () => ctx.fill(),
    fillRect: (x, y, w, h) => ctx.fillRect(x, y, w, h),
    strokeRect: (x, y, w, h) => ctx.strokeRect(x, y, w, h),
    fillText: (text, x, y) => ctx.fillText(text, x, y),
    measureText: (text) => ctx.measureText(text),
    getImageData: (x, y, w, h) => {
      const img = ctx.getImageData(x, y, w, h);
      return { data: img.data, width: img.width, height: img.height };
    },
    putImageData: (image: RgbaImage, x: number, y: number) => {
      const clamped = new Uint8ClampedArray(image.data);
      ctx.putImageData(new ImageData(clamped, image.width, image.height), x, y);
    },
  };
}
