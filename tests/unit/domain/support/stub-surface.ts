import type { DrawSurface, RgbaImage } from "@/contracts";

export interface RecordedCall {
  readonly op: string;
  readonly args: readonly unknown[];
}

export class StubRgbaSurface implements DrawSurface {
  public readonly width: number;
  public readonly height: number;
  public readonly buffer: Uint8ClampedArray;
  public readonly calls: RecordedCall[] = [];

  public fillStyle = "#000000";
  public strokeStyle = "#000000";
  public lineWidth = 1;
  public lineCap: "butt" | "round" | "square" = "butt";
  public lineJoin: "miter" | "round" | "bevel" = "miter";
  public globalAlpha = 1;
  public font = "12px sans-serif";
  public textBaseline: "top" | "middle" | "alphabetic" | "bottom" = "alphabetic";

  private readonly stateStack: Array<{
    fillStyle: string;
    strokeStyle: string;
    lineWidth: number;
    lineCap: "butt" | "round" | "square";
    lineJoin: "miter" | "round" | "bevel";
    globalAlpha: number;
    font: string;
    textBaseline: "top" | "middle" | "alphabetic" | "bottom";
  }> = [];

  public constructor(
    width: number,
    height: number,
    fillRgba?: readonly [number, number, number, number],
  ) {
    this.width = width;
    this.height = height;
    this.buffer = new Uint8ClampedArray(width * height * 4);
    if (fillRgba) {
      for (let i = 0; i < this.buffer.length; i += 4) {
        this.buffer[i] = fillRgba[0];
        this.buffer[i + 1] = fillRgba[1];
        this.buffer[i + 2] = fillRgba[2];
        this.buffer[i + 3] = fillRgba[3];
      }
    }
  }

  public getPixel(x: number, y: number): [number, number, number, number] {
    const idx = (y * this.width + x) * 4;
    return [
      this.buffer[idx] ?? 0,
      this.buffer[idx + 1] ?? 0,
      this.buffer[idx + 2] ?? 0,
      this.buffer[idx + 3] ?? 0,
    ];
  }

  public setPixel(x: number, y: number, rgba: readonly [number, number, number, number]): void {
    const idx = (y * this.width + x) * 4;
    this.buffer[idx] = rgba[0];
    this.buffer[idx + 1] = rgba[1];
    this.buffer[idx + 2] = rgba[2];
    this.buffer[idx + 3] = rgba[3];
  }

  public save(): void {
    this.stateStack.push({
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      lineWidth: this.lineWidth,
      lineCap: this.lineCap,
      lineJoin: this.lineJoin,
      globalAlpha: this.globalAlpha,
      font: this.font,
      textBaseline: this.textBaseline,
    });
    this.calls.push({ op: "save", args: [] });
  }

  public restore(): void {
    const prev = this.stateStack.pop();
    if (prev) {
      this.fillStyle = prev.fillStyle;
      this.strokeStyle = prev.strokeStyle;
      this.lineWidth = prev.lineWidth;
      this.lineCap = prev.lineCap;
      this.lineJoin = prev.lineJoin;
      this.globalAlpha = prev.globalAlpha;
      this.font = prev.font;
      this.textBaseline = prev.textBaseline;
    }
    this.calls.push({ op: "restore", args: [] });
  }

  public beginPath(): void {
    this.calls.push({ op: "beginPath", args: [] });
  }

  public moveTo(x: number, y: number): void {
    this.calls.push({ op: "moveTo", args: [x, y] });
  }

  public lineTo(x: number, y: number): void {
    this.calls.push({ op: "lineTo", args: [x, y] });
  }

  public arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void {
    this.calls.push({ op: "arc", args: [x, y, radius, startAngle, endAngle] });
  }

  public closePath(): void {
    this.calls.push({ op: "closePath", args: [] });
  }

  public stroke(): void {
    this.calls.push({ op: "stroke", args: [this.strokeStyle, this.lineWidth] });
  }

  public fill(): void {
    this.calls.push({ op: "fill", args: [this.fillStyle] });
  }

  public fillRect(x: number, y: number, w: number, h: number): void {
    this.calls.push({ op: "fillRect", args: [x, y, w, h, this.fillStyle] });
  }

  public strokeRect(x: number, y: number, w: number, h: number): void {
    this.calls.push({ op: "strokeRect", args: [x, y, w, h, this.strokeStyle, this.lineWidth] });
  }

  public fillText(text: string, x: number, y: number): void {
    this.calls.push({ op: "fillText", args: [text, x, y, this.fillStyle] });
  }

  public measureText(text: string): { readonly width: number } {
    return { width: text.length * 7 };
  }

  public getImageData(x: number, y: number, w: number, h: number): RgbaImage {
    this.calls.push({ op: "getImageData", args: [x, y, w, h] });
    const out = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const srcIdx = ((y + row) * this.width + (x + col)) * 4;
        const dstIdx = (row * w + col) * 4;
        out[dstIdx] = this.buffer[srcIdx] ?? 0;
        out[dstIdx + 1] = this.buffer[srcIdx + 1] ?? 0;
        out[dstIdx + 2] = this.buffer[srcIdx + 2] ?? 0;
        out[dstIdx + 3] = this.buffer[srcIdx + 3] ?? 0;
      }
    }
    return { data: out, width: w, height: h };
  }

  public putImageData(image: RgbaImage, x: number, y: number): void {
    this.calls.push({ op: "putImageData", args: [x, y, image.width, image.height] });
    for (let row = 0; row < image.height; row++) {
      for (let col = 0; col < image.width; col++) {
        const dstIdx = ((y + row) * this.width + (x + col)) * 4;
        const srcIdx = (row * image.width + col) * 4;
        this.buffer[dstIdx] = image.data[srcIdx] ?? 0;
        this.buffer[dstIdx + 1] = image.data[srcIdx + 1] ?? 0;
        this.buffer[dstIdx + 2] = image.data[srcIdx + 2] ?? 0;
        this.buffer[dstIdx + 3] = image.data[srcIdx + 3] ?? 0;
      }
    }
  }
}
