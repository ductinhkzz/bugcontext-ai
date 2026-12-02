import type {
  AnnotationBase,
  AnnotationDoc,
  AnnotationOp,
  CssPoint,
  ElementRef,
} from "@/contracts";
import {
  MAX_ANNOTATION_OPS,
  MAX_PEN_POINTS_PER_OP,
  MAX_PEN_POINTS_TOTAL,
  MIN_REGION_CSS_PX,
} from "@/contracts/constants";
import { stableHash } from "./stable-hash";

export interface AnnotationHistory {
  readonly past: readonly AnnotationDoc[];
  readonly present: AnnotationDoc;
  readonly future: readonly AnnotationDoc[];
}

export function createAnnotationDoc(
  base: AnnotationBase,
  selectedElement?: ElementRef,
): AnnotationDoc {
  const ops: AnnotationOp[] = [];
  if (
    selectedElement?.rect &&
    selectedElement.rect.width >= MIN_REGION_CSS_PX &&
    selectedElement.rect.height >= MIN_REGION_CSS_PX
  ) {
    ops.push({
      type: "rect",
      id: "picker-1",
      color: "accent",
      width: 3,
      rect: selectedElement.rect,
      origin: "picker",
      label: selectedElement.primary.slice(0, 300),
    });
  }
  return {
    version: 1,
    base,
    ops,
  };
}

export function createAnnotationHistory(doc: AnnotationDoc): AnnotationHistory {
  return {
    past: [],
    present: doc,
    future: [],
  };
}

function countPenPoints(ops: readonly AnnotationOp[]): number {
  let total = 0;
  for (const op of ops) {
    if (op.type === "pen") total += op.points.length;
  }
  return total;
}

export function nextBadgeNumber(doc: AnnotationDoc): number {
  const used = new Set<number>();
  for (const op of doc.ops) {
    if (op.type === "badge") used.add(op.number);
  }
  for (let n = 1; n <= 99; n++) {
    if (!used.has(n)) return n;
  }
  return 99;
}

export function hasRedactOps(doc: AnnotationDoc): boolean {
  return doc.ops.some((op) => op.type === "redact");
}

export function computeDocHash(doc: AnnotationDoc): string {
  return stableHash(JSON.stringify(doc));
}

function pushPresent(history: AnnotationHistory, nextPresent: AnnotationDoc): AnnotationHistory {
  return {
    past: [...history.past, history.present],
    present: nextPresent,
    future: [],
  };
}

export function appendAnnotationOp(
  history: AnnotationHistory,
  op: AnnotationOp,
): AnnotationHistory {
  const { present } = history;
  if (present.ops.length >= MAX_ANNOTATION_OPS) {
    return history;
  }
  if (present.ops.some((existing) => existing.id === op.id)) {
    return history;
  }
  if (op.type === "rect" || op.type === "redact") {
    if (op.rect.width < MIN_REGION_CSS_PX || op.rect.height < MIN_REGION_CSS_PX) {
      return history;
    }
  }
  if (op.type === "pen") {
    if (op.points.length < 2 || op.points.length > MAX_PEN_POINTS_PER_OP) {
      return history;
    }
    if (countPenPoints(present.ops) + op.points.length > MAX_PEN_POINTS_TOTAL) {
      return history;
    }
  }
  if (op.type === "badge") {
    if (op.number < 1 || op.number > 99) return history;
    if (
      present.ops.some((existing) => existing.type === "badge" && existing.number === op.number)
    ) {
      return history;
    }
  }
  return pushPresent(history, {
    ...present,
    ops: [...present.ops, op],
  });
}

export function moveBadgeOp(
  history: AnnotationHistory,
  id: string,
  at: CssPoint,
): AnnotationHistory {
  const { present } = history;
  const idx = present.ops.findIndex((op) => op.id === id && op.type === "badge");
  if (idx === -1) return history;
  const current = present.ops[idx];
  if (!current || current.type !== "badge") return history;
  const nextOps = [...present.ops];
  nextOps[idx] = { ...current, at };
  return pushPresent(history, { ...present, ops: nextOps });
}

export function linkBadgeStep(
  history: AnnotationHistory,
  id: string,
  linkedStepSeq?: number,
): AnnotationHistory {
  const { present } = history;
  const idx = present.ops.findIndex((op) => op.id === id && op.type === "badge");
  if (idx === -1) return history;
  const current = present.ops[idx];
  if (!current || current.type !== "badge") return history;
  const { linkedStepSeq: _prev, ...rest } = current;
  const nextBadge =
    linkedStepSeq !== undefined && linkedStepSeq > 0 ? { ...rest, linkedStepSeq } : rest;
  const nextOps = [...present.ops];
  nextOps[idx] = nextBadge;
  return pushPresent(history, { ...present, ops: nextOps });
}

export function clearAnnotationOps(history: AnnotationHistory): AnnotationHistory {
  if (history.present.ops.length === 0) return history;
  return pushPresent(history, { ...history.present, ops: [] });
}

export function undoAnnotation(history: AnnotationHistory): AnnotationHistory {
  if (history.past.length === 0) return history;
  const prev = history.past[history.past.length - 1];
  if (!prev) return history;
  return {
    past: history.past.slice(0, -1),
    present: prev,
    future: [history.present, ...history.future],
  };
}

export function redoAnnotation(history: AnnotationHistory): AnnotationHistory {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  if (!next) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}
