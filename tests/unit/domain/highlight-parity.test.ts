import { describe, expect, test } from "bun:test";
import { renderOps } from "@/domain/annotation-render";
import { drawPickerHighlight } from "@/domain/highlight-draw";
import { StubRgbaSurface } from "./support/stub-surface";

describe("highlightDraw M1 parity", () => {
  test("renderOps on a picker rect emits identical DrawSurface calls to drawPickerHighlight", () => {
    const s1 = new StubRgbaSurface(1280, 800);
    const s2 = new StubRgbaSurface(1280, 800);
    const rect = { x: 100, y: 120, width: 200, height: 48 };
    const label = '[data-testid="submit-btn"]';

    drawPickerHighlight(s1, {
      rect,
      pxPerCss: 1,
      label,
      color: "#1D4ED8",
      lineWidthPx: 3,
      withScrim: true,
    });

    renderOps(s2, {
      version: 1,
      base: { width: 1280, height: 800, dpr: 1 },
      ops: [
        {
          type: "rect",
          id: "picker-1",
          color: "accent",
          width: 3,
          rect,
          origin: "picker",
          label,
        },
      ],
    });

    const stripSaveRestore = (calls: typeof s1.calls) =>
      calls.filter((c) => c.op !== "save" && c.op !== "restore");

    expect(stripSaveRestore(s2.calls)).toEqual(stripSaveRestore(s1.calls));
  });
});
