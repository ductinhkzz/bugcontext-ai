import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AnnotationColor,
  AnnotationDoc,
  AnnotationOp,
  BadgeOp,
  CssPoint,
  ElementRef,
  ScreenshotBase,
} from "@/contracts";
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
  type AnnotationHistory,
} from "@/domain/annotation-doc";

export type AnnotatorTool = "pen" | "rect" | "redact" | "badge";

export interface UseAnnotatorOptions {
  readonly base: ScreenshotBase;
  readonly selectedElement?: ElementRef | undefined;
  readonly initialDoc?: AnnotationDoc | undefined;
  readonly onDocChange?: ((doc: AnnotationDoc) => void) | undefined;
}

export interface UseAnnotatorResult {
  readonly doc: AnnotationDoc;
  readonly activeTool: AnnotatorTool;
  readonly setActiveTool: (tool: AnnotatorTool) => void;
  readonly activeColor: AnnotationColor;
  readonly setActiveColor: (color: AnnotationColor) => void;
  readonly selectedBadgeId: string | null;
  readonly selectedBadge: BadgeOp | null;
  readonly setSelectedBadgeId: (id: string | null) => void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly canClear: boolean;
  readonly nextBadgeNum: number;
  readonly commitOp: (op: AnnotationOp) => void;
  readonly moveBadge: (id: string, at: CssPoint) => void;
  readonly linkBadge: (id: string, linkedStepSeq?: number) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly clear: () => void;
}

export function useAnnotator({
  base,
  selectedElement,
  initialDoc,
  onDocChange,
}: UseAnnotatorOptions): UseAnnotatorResult {
  const [history, setHistory] = useState<AnnotationHistory>(() =>
    createAnnotationHistory(
      initialDoc ??
        createAnnotationDoc(
          { width: base.cssWidth, height: base.cssHeight, dpr: base.dpr },
          selectedElement,
        ),
    ),
  );
  const [activeTool, setActiveTool] = useState<AnnotatorTool>("rect");
  const [activeColor, setActiveColor] = useState<AnnotationColor>("danger");
  const [selectedBadgeId, setSelectedBadgeId] = useState<string | null>(null);

  const isFirstRenderRef = useRef(true);
  const onDocChangeRef = useRef(onDocChange);
  useEffect(() => {
    onDocChangeRef.current = onDocChange;
  });

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    onDocChangeRef.current?.(history.present);
  }, [history.present]);

  const selectedBadge = useMemo(() => {
    if (!selectedBadgeId) return null;
    const found = history.present.ops.find(
      (op): op is BadgeOp => op.type === "badge" && op.id === selectedBadgeId,
    );
    return found ?? null;
  }, [history.present.ops, selectedBadgeId]);

  useEffect(() => {
    if (selectedBadgeId && !selectedBadge) {
      setSelectedBadgeId(null);
    }
  }, [selectedBadgeId, selectedBadge]);

  const commitOp = useCallback((op: AnnotationOp): void => {
    setHistory((prev) => appendAnnotationOp(prev, op));
    if (op.type === "badge") {
      setSelectedBadgeId(op.id);
    }
  }, []);

  const moveBadge = useCallback((id: string, at: CssPoint): void => {
    setHistory((prev) => moveBadgeOp(prev, id, at));
    setSelectedBadgeId(id);
  }, []);

  const linkBadge = useCallback((id: string, linkedStepSeq?: number): void => {
    setHistory((prev) => linkBadgeStep(prev, id, linkedStepSeq));
  }, []);

  const undo = useCallback((): void => {
    setHistory((prev) => undoAnnotation(prev));
  }, []);

  const redo = useCallback((): void => {
    setHistory((prev) => redoAnnotation(prev));
  }, []);

  const clear = useCallback((): void => {
    setHistory((prev) => clearAnnotationOps(prev));
    setSelectedBadgeId(null);
  }, []);

  const nextBadgeNum = useMemo(() => nextBadgeNumber(history.present), [history.present]);

  return {
    doc: history.present,
    activeTool,
    setActiveTool,
    activeColor,
    setActiveColor,
    selectedBadgeId,
    selectedBadge,
    setSelectedBadgeId,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    canClear: history.present.ops.length > 0,
    nextBadgeNum,
    commitOp,
    moveBadge,
    linkBadge,
    undo,
    redo,
    clear,
  };
}
