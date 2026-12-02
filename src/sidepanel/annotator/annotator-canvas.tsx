import { useCallback, useEffect, useRef, type PointerEvent } from "react";
import { createDomSurface } from "@/adapters/dom-surface";
import type {
  AnnotationColor,
  AnnotationDoc,
  AnnotationOp,
  CssPoint,
  ScreenshotBase,
} from "@/contracts";
import { MAX_PEN_POINTS_PER_OP } from "@/contracts/constants";
import { renderOps } from "@/domain/annotation-render";
import {
  clientPointToCssPoint,
  createAnnotationOpId,
  findBadgeAtPoint,
  rectFromPoints,
} from "./pointer-tools";
import type { AnnotatorTool } from "./use-annotator";

export interface AnnotatorCanvasProps {
  readonly base: ScreenshotBase;
  readonly doc: AnnotationDoc;
  readonly activeTool: AnnotatorTool;
  readonly activeColor: AnnotationColor;
  readonly nextBadgeNum: number;
  readonly onCommitOp: (op: AnnotationOp) => void;
  readonly onMoveBadge: (id: string, at: CssPoint) => void;
  readonly onSelectBadge: (id: string | null) => void;
  readonly onContextUnavailable: () => void;
}

type DragSession =
  | {
      readonly kind: "pen";
      readonly pointerId: number;
      readonly id: string;
      readonly points: CssPoint[];
    }
  | {
      readonly kind: "rect" | "redact";
      readonly pointerId: number;
      readonly id: string;
      readonly start: CssPoint;
      current: CssPoint;
    }
  | {
      readonly kind: "badge-move";
      readonly pointerId: number;
      readonly badgeId: string;
      readonly start: CssPoint;
      current: CssPoint;
    };

export function AnnotatorCanvas({
  base,
  doc,
  activeTool,
  activeColor,
  nextBadgeNum,
  onCommitOp,
  onMoveBadge,
  onSelectBadge,
  onContextUnavailable,
}: AnnotatorCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const rafRef = useRef<number | null>(null);
  const docRef = useRef(doc);

  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  const drawFrame = useCallback((): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      onContextUnavailable();
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const img = imageRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }

    const currentDoc = docRef.current;
    const drag = dragRef.current;

    let previewDoc: AnnotationDoc = currentDoc;
    if (drag) {
      if (drag.kind === "pen" && drag.points.length >= 2) {
        previewDoc = {
          ...currentDoc,
          ops: [
            ...currentDoc.ops,
            {
              type: "pen",
              id: drag.id,
              color: activeColor,
              width: 3,
              points: drag.points,
            },
          ],
        };
      } else if (drag.kind === "rect" || drag.kind === "redact") {
        const rect = rectFromPoints(drag.start, drag.current, base.cssWidth, base.cssHeight);
        if (rect) {
          const draftOp: AnnotationOp =
            drag.kind === "rect"
              ? {
                  type: "rect",
                  id: drag.id,
                  color: activeColor,
                  width: 3,
                  rect,
                  origin: "user",
                }
              : {
                  type: "redact",
                  id: drag.id,
                  rect,
                  blockSize: 12,
                };
          previewDoc = {
            ...currentDoc,
            ops: [...currentDoc.ops, draftOp],
          };
        }
      } else if (drag.kind === "badge-move") {
        previewDoc = {
          ...currentDoc,
          ops: currentDoc.ops.map((op) =>
            op.type === "badge" && op.id === drag.badgeId ? { ...op, at: drag.current } : op,
          ),
        };
      }
    }

    const surface = createDomSurface(ctx, canvas.width, canvas.height);
    renderOps(surface, previewDoc, { previewRedact: true });
  }, [activeColor, base.cssHeight, base.cssWidth, onContextUnavailable]);

  const scheduleDraw = useCallback((): void => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      drawFrame();
    });
  }, [drawFrame]);

  useEffect(() => {
    const img = new Image();
    imageRef.current = img;
    img.onload = () => {
      scheduleDraw();
    };
    img.onerror = () => {
      onContextUnavailable();
    };
    img.src = base.dataUrl;

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [base.dataUrl, onContextUnavailable, scheduleDraw]);

  useEffect(() => {
    scheduleDraw();
  }, [doc, scheduleDraw]);

  const toCssPoint = (event: PointerEvent<HTMLCanvasElement>): CssPoint => {
    const rect = event.currentTarget.getBoundingClientRect();
    return clientPointToCssPoint(event.clientX, event.clientY, rect, base.cssWidth, base.cssHeight);
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const pt = toCssPoint(event);

    if (activeTool === "badge") {
      const hit = findBadgeAtPoint(doc.ops, pt);
      if (hit) {
        onSelectBadge(hit.id);
        dragRef.current = {
          kind: "badge-move",
          pointerId: event.pointerId,
          badgeId: hit.id,
          start: pt,
          current: pt,
        };
        return;
      }
      onCommitOp({
        type: "badge",
        id: createAnnotationOpId("badge"),
        number: nextBadgeNum,
        at: pt,
      });
      return;
    }

    if (activeTool === "pen") {
      dragRef.current = {
        kind: "pen",
        pointerId: event.pointerId,
        id: createAnnotationOpId("pen"),
        points: [pt],
      };
      return;
    }

    dragRef.current = {
      kind: activeTool,
      pointerId: event.pointerId,
      id: createAnnotationOpId(activeTool),
      start: pt,
      current: pt,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const pt = toCssPoint(event);

    if (drag.kind === "pen") {
      const last = drag.points[drag.points.length - 1];
      if (
        last &&
        Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5 &&
        drag.points.length < MAX_PEN_POINTS_PER_OP
      ) {
        drag.points.push(pt);
        scheduleDraw();
      }
      return;
    }

    drag.current = pt;
    scheduleDraw();
  };

  const finishDrag = (event: PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const pt = toCssPoint(event);

    if (drag.kind === "pen") {
      const points =
        drag.points.length === 1 ? [...drag.points, { x: pt.x + 1, y: pt.y + 1 }] : drag.points;
      if (points.length >= 2) {
        onCommitOp({
          type: "pen",
          id: drag.id,
          color: activeColor,
          width: 3,
          points,
        });
      }
      scheduleDraw();
      return;
    }

    if (drag.kind === "badge-move") {
      if (Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) > 2) {
        onMoveBadge(drag.badgeId, pt);
      }
      scheduleDraw();
      return;
    }

    const rect = rectFromPoints(drag.start, pt, base.cssWidth, base.cssHeight);
    if (rect) {
      if (drag.kind === "rect") {
        onCommitOp({
          type: "rect",
          id: drag.id,
          color: activeColor,
          width: 3,
          rect,
          origin: "user",
        });
      } else {
        onCommitOp({
          type: "redact",
          id: drag.id,
          rect,
          blockSize: 12,
        });
      }
    }
    scheduleDraw();
  };

  return (
    <canvas
      ref={canvasRef}
      data-testid="annotator-canvas"
      width={base.width}
      height={base.height}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      aria-label="Screenshot annotation canvas"
      className="block h-full w-full cursor-crosshair"
      style={{ touchAction: "none" }}
    />
  );
}
