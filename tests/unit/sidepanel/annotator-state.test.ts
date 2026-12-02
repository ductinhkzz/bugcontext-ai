import { describe, expect, test } from "bun:test";
import {
  appendAnnotationOp,
  clearAnnotationOps,
  createAnnotationDoc,
  createAnnotationHistory,
  linkBadgeStep,
  moveBadgeOp,
  nextBadgeNumber,
  redoAnnotation,
  undoAnnotation,
} from "@/domain/annotation-doc";
import {
  clientPointToCssPoint,
  findBadgeAtPoint,
  rectFromPoints,
} from "@/sidepanel/annotator/pointer-tools";

describe("annotator pointer-tools and state lifecycle", () => {
  test("maps client coordinates to CSS viewport space and clamps to bounds", () => {
    const rect = { left: 20, top: 40, width: 320, height: 200 };
    expect(clientPointToCssPoint(180, 140, rect, 1280, 800)).toEqual({ x: 640, y: 400 });
    expect(clientPointToCssPoint(-50, 999, rect, 1280, 800)).toEqual({ x: 0, y: 800 });
  });

  test("normalizes drag rectangles in any direction and discards tiny < 4 px drags", () => {
    expect(rectFromPoints({ x: 100, y: 120 }, { x: 40, y: 60 })).toEqual({
      x: 40,
      y: 60,
      width: 60,
      height: 60,
    });
    expect(rectFromPoints({ x: 10, y: 10 }, { x: 12, y: 30 })).toBeNull();
  });

  test("hit-tests badges and manages undo/redo/clear + step linking", () => {
    const baseDoc = createAnnotationDoc(
      { width: 1280, height: 800, dpr: 2 },
      {
        primary: '[data-testid="btn-checkout"]',
        fallbacks: [],
        tag: "button",
        rect: { x: 100, y: 200, width: 120, height: 40 },
      },
    );
    let history = createAnnotationHistory(baseDoc);
    expect(history.present.ops).toHaveLength(1);

    history = appendAnnotationOp(history, {
      type: "redact",
      id: "redact-1",
      rect: { x: 20, y: 30, width: 160, height: 48 },
      blockSize: 12,
    });

    const b1Num = nextBadgeNumber(history.present);
    expect(b1Num).toBe(1);
    history = appendAnnotationOp(history, {
      type: "badge",
      id: "badge-1",
      number: b1Num,
      at: { x: 300, y: 300 },
    });
    history = linkBadgeStep(history, "badge-1", 4);

    const b2Num = nextBadgeNumber(history.present);
    expect(b2Num).toBe(2);
    history = appendAnnotationOp(history, {
      type: "badge",
      id: "badge-2",
      number: b2Num,
      at: { x: 500, y: 350 },
    });

    const hit = findBadgeAtPoint(history.present.ops, { x: 304, y: 296 }, 16);
    expect(hit?.id).toBe("badge-1");
    expect(findBadgeAtPoint(history.present.ops, { x: 10, y: 10 }, 16)).toBeNull();

    history = moveBadgeOp(history, "badge-1", { x: 320, y: 310 });
    const movedBadge = history.present.ops.find((op) => op.id === "badge-1");
    expect(movedBadge?.type).toBe("badge");
    if (movedBadge?.type === "badge") {
      expect(movedBadge.at).toEqual({ x: 320, y: 310 });
      expect(movedBadge.linkedStepSeq).toBe(4);
    }

    history = undoAnnotation(history);
    const revertedBadge = history.present.ops.find((op) => op.id === "badge-1");
    if (revertedBadge?.type === "badge") {
      expect(revertedBadge.at).toEqual({ x: 300, y: 300 });
    }

    history = redoAnnotation(history);
    const redoneBadge = history.present.ops.find((op) => op.id === "badge-1");
    if (redoneBadge?.type === "badge") {
      expect(redoneBadge.at).toEqual({ x: 320, y: 310 });
    }

    history = clearAnnotationOps(history);
    expect(history.present.ops).toHaveLength(0);
  });
});
