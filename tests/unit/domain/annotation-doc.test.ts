import { describe, expect, test } from "bun:test";
import {
  appendAnnotationOp,
  clearAnnotationOps,
  createAnnotationDoc,
  createAnnotationHistory,
  hasRedactOps,
  linkBadgeStep,
  moveBadgeOp,
  nextBadgeNumber,
  redoAnnotation,
  undoAnnotation,
} from "@/domain/annotation-doc";

describe("annotationDoc reducers & history", () => {
  test("auto-creates picker rect and supports append, move, link, undo/redo, and clear", () => {
    const doc = createAnnotationDoc(
      { width: 1280, height: 800, dpr: 2 },
      {
        primary: '[data-testid="pay"]',
        fallbacks: [],
        tag: "button",
        rect: { x: 10, y: 20, width: 100, height: 48 },
      },
    );
    expect(doc.ops.length).toBe(1);
    expect(doc.ops[0]?.type).toBe("rect");

    let hist = createAnnotationHistory(doc);
    hist = appendAnnotationOp(hist, {
      type: "badge",
      id: "b-1",
      number: nextBadgeNumber(hist.present),
      at: { x: 60, y: 40 },
    });
    expect(hist.present.ops.length).toBe(2);

    hist = linkBadgeStep(hist, "b-1", 3);
    const linked = hist.present.ops[1];
    expect(linked?.type === "badge" ? linked.linkedStepSeq : null).toBe(3);

    hist = moveBadgeOp(hist, "b-1", { x: 80, y: 90 });
    const moved = hist.present.ops[1];
    expect(moved?.type === "badge" ? moved.at : null).toEqual({ x: 80, y: 90 });

    hist = undoAnnotation(hist);
    const unmoved = hist.present.ops[1];
    expect(unmoved?.type === "badge" ? unmoved.at : null).toEqual({ x: 60, y: 40 });

    hist = redoAnnotation(hist);
    expect(hist.present.ops[1]?.type === "badge" ? hist.present.ops[1].at : null).toEqual({
      x: 80,
      y: 90,
    });

    hist = appendAnnotationOp(hist, {
      type: "redact",
      id: "rd-1",
      rect: { x: 50, y: 50, width: 80, height: 30 },
      blockSize: 12,
    });
    expect(hasRedactOps(hist.present)).toBe(true);

    hist = clearAnnotationOps(hist);
    expect(hist.present.ops.length).toBe(0);
    expect(hasRedactOps(hist.present)).toBe(false);
  });

  test("rejects tiny rect/redact ops (<4px) and duplicate badge numbers", () => {
    let hist = createAnnotationHistory(createAnnotationDoc({ width: 800, height: 600, dpr: 1 }));
    hist = appendAnnotationOp(hist, {
      type: "redact",
      id: "tiny",
      rect: { x: 0, y: 0, width: 3, height: 20 },
      blockSize: 12,
    });
    expect(hist.present.ops.length).toBe(0);

    hist = appendAnnotationOp(hist, {
      type: "badge",
      id: "b1",
      number: 1,
      at: { x: 10, y: 10 },
    });
    hist = appendAnnotationOp(hist, {
      type: "badge",
      id: "b2",
      number: 1,
      at: { x: 20, y: 20 },
    });
    expect(hist.present.ops.length).toBe(1);
  });
});
