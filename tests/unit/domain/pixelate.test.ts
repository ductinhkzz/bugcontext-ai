import { describe, expect, test } from "bun:test";
import { pixelateRgba, solidFillRgba } from "@/domain/pixelate";

describe("pixelate", () => {
  test("pixelates >=24px regions with block >=12 and opaque alpha=255", () => {
    const data = new Uint8ClampedArray(24 * 24 * 4);
    for (let i = 0; i < data.length; i += 4) {
      const px = (i / 4) % 24;
      data[i] = px % 2 === 0 ? 200 : 20;
      data[i + 1] = 40;
      data[i + 2] = 60;
      data[i + 3] = 128;
    }
    const img = { data, width: 24, height: 24 };
    pixelateRgba(img, 4); // clamped to >= 12

    // First 12x12 tile must share identical opaque averaged pixel
    const first = [data[0], data[1], data[2], data[3]];
    expect(first).toEqual([110, 40, 60, 255]);
    expect([data[4], data[5], data[6], data[7]]).toEqual(first);
  });

  test("uses solid opaque fill when region < 24px on either side", () => {
    const data = new Uint8ClampedArray(20 * 30 * 4).fill(250);
    const img = { data, width: 20, height: 30 };
    pixelateRgba(img, 12);
    expect([data[0], data[1], data[2], data[3]]).toEqual([11, 16, 32, 255]);

    const data2 = new Uint8ClampedArray(4 * 4 * 4);
    solidFillRgba({ data: data2, width: 4, height: 4 }, [1, 2, 3, 255]);
    expect([data2[0], data2[1], data2[2], data2[3]]).toEqual([1, 2, 3, 255]);
  });
});
