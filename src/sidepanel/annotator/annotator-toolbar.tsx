import { useRef, useState, type KeyboardEvent } from "react";
import { Check, CircleDot, EyeOff, Pencil, Redo2, Square, Trash2, Undo2 } from "lucide-react";
import type { AnnotatorTool } from "./use-annotator";

export interface AnnotatorToolbarProps {
  readonly activeTool: AnnotatorTool;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly canClear: boolean;
  readonly onSelectTool: (tool: AnnotatorTool) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onClear: () => void;
  readonly onDone: () => void;
}

const TOTAL_ITEMS = 8;

export function AnnotatorToolbar({
  activeTool,
  canUndo,
  canRedo,
  canClear,
  onSelectTool,
  onUndo,
  onRedo,
  onClear,
  onDone,
}: AnnotatorToolbarProps) {
  const [focusedIdx, setFocusedIdx] = useState(0);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const setBtnRef = (index: number) => (el: HTMLButtonElement | null) => {
    btnRefs.current[index] = el;
  };

  const focusIndex = (nextIdx: number): void => {
    const wrapped = (nextIdx + TOTAL_ITEMS) % TOTAL_ITEMS;
    setFocusedIdx(wrapped);
    btnRefs.current[wrapped]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        focusIndex(focusedIdx + 1);
        break;
      case "ArrowLeft":
        event.preventDefault();
        focusIndex(focusedIdx - 1);
        break;
      case "Home":
        event.preventDefault();
        focusIndex(0);
        break;
      case "End":
        event.preventDefault();
        focusIndex(TOTAL_ITEMS - 1);
        break;
    }
  };

  const toolClass = (selected: boolean): string =>
    `flex h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-[10px] border border-border-strong px-1.5 text-[12px] font-semibold contrast-border ${
      selected ? "bg-accent text-on-accent" : "bg-surface text-text"
    }`;

  const actionClass =
    "flex h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-[10px] border border-border-strong bg-surface px-1.5 text-[12px] font-semibold text-text disabled:opacity-50 contrast-border";

  return (
    <div
      role="toolbar"
      aria-label="Screenshot annotation tools"
      data-testid="annotator-toolbar"
      onKeyDown={handleKeyDown}
      className="mt-2 flex h-[104px] shrink-0 flex-col justify-between gap-2"
    >
      {/* Row 1: Tools (48px) */}
      <div className="grid h-[48px] grid-cols-4 gap-2">
        <button
          ref={setBtnRef(0)}
          type="button"
          data-testid="tool-pen"
          aria-label="Pen tool"
          aria-pressed={activeTool === "pen"}
          tabIndex={focusedIdx === 0 ? 0 : -1}
          onFocus={() => setFocusedIdx(0)}
          onClick={() => onSelectTool("pen")}
          className={toolClass(activeTool === "pen")}
        >
          <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Pen</span>
        </button>

        <button
          ref={setBtnRef(1)}
          type="button"
          data-testid="tool-rect"
          aria-label="Rectangle highlight tool"
          aria-pressed={activeTool === "rect"}
          tabIndex={focusedIdx === 1 ? 0 : -1}
          onFocus={() => setFocusedIdx(1)}
          onClick={() => onSelectTool("rect")}
          className={toolClass(activeTool === "rect")}
        >
          <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Rect</span>
        </button>

        <button
          ref={setBtnRef(2)}
          type="button"
          data-testid="tool-redact"
          aria-label="Redact region tool"
          aria-pressed={activeTool === "redact"}
          tabIndex={focusedIdx === 2 ? 0 : -1}
          onFocus={() => setFocusedIdx(2)}
          onClick={() => onSelectTool("redact")}
          className={toolClass(activeTool === "redact")}
        >
          <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Redact</span>
        </button>

        <button
          ref={setBtnRef(3)}
          type="button"
          data-testid="tool-badge"
          aria-label="Numbered step badge tool"
          aria-pressed={activeTool === "badge"}
          tabIndex={focusedIdx === 3 ? 0 : -1}
          onFocus={() => setFocusedIdx(3)}
          onClick={() => onSelectTool("badge")}
          className={toolClass(activeTool === "badge")}
        >
          <CircleDot className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Badge</span>
        </button>
      </div>

      {/* Row 2: History & Finish (48px) */}
      <div className="grid h-[48px] grid-cols-4 gap-2">
        <button
          ref={setBtnRef(4)}
          type="button"
          data-testid="tool-undo"
          aria-label="Undo annotation"
          disabled={!canUndo}
          tabIndex={focusedIdx === 4 ? 0 : -1}
          onFocus={() => setFocusedIdx(4)}
          onClick={onUndo}
          className={actionClass}
        >
          <Undo2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Undo</span>
        </button>

        <button
          ref={setBtnRef(5)}
          type="button"
          data-testid="tool-redo"
          aria-label="Redo annotation"
          disabled={!canRedo}
          tabIndex={focusedIdx === 5 ? 0 : -1}
          onFocus={() => setFocusedIdx(5)}
          onClick={onRedo}
          className={actionClass}
        >
          <Redo2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Redo</span>
        </button>

        <button
          ref={setBtnRef(6)}
          type="button"
          data-testid="tool-clear"
          aria-label="Clear all annotations"
          disabled={!canClear}
          tabIndex={focusedIdx === 6 ? 0 : -1}
          onFocus={() => setFocusedIdx(6)}
          onClick={onClear}
          className={actionClass}
        >
          <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Clear</span>
        </button>

        <button
          ref={setBtnRef(7)}
          type="button"
          data-testid="tool-done"
          aria-label="Done annotating"
          tabIndex={focusedIdx === 7 ? 0 : -1}
          onFocus={() => setFocusedIdx(7)}
          onClick={onDone}
          className="flex h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-[10px] border border-border-strong bg-accent px-1.5 text-[12px] font-semibold text-on-accent contrast-border"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Done</span>
        </button>
      </div>
    </div>
  );
}
