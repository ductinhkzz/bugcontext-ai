import { useEffect } from "react";
import type { AnnotationDoc, ElementRef, ReproStep, ScreenshotBase } from "@/contracts";
import { isMacPlatform } from "../hooks/use-panel-shortcuts";
import { AnnotatorCanvas } from "./annotator-canvas";
import { AnnotatorToolbar } from "./annotator-toolbar";
import { StepLinkPicker } from "./step-link-picker";
import { useAnnotator } from "./use-annotator";

export interface AnnotatorShellProps {
  readonly base: ScreenshotBase;
  readonly steps: readonly ReproStep[];
  readonly selectedElement?: ElementRef | undefined;
  readonly initialDoc?: AnnotationDoc | undefined;
  readonly aspectRatio: string;
  readonly onDocChange: (doc: AnnotationDoc) => void;
  readonly onDone: (doc: AnnotationDoc) => void;
  readonly onContextUnavailable: () => void;
}

export function AnnotatorShell({
  base,
  steps,
  selectedElement,
  initialDoc,
  aspectRatio,
  onDocChange,
  onDone,
  onContextUnavailable,
}: AnnotatorShellProps) {
  const {
    doc,
    activeTool,
    setActiveTool,
    activeColor,
    selectedBadge,
    setSelectedBadgeId,
    canUndo,
    canRedo,
    canClear,
    nextBadgeNum,
    commitOp,
    moveBadge,
    linkBadge,
    undo,
    redo,
    clear,
  } = useAnnotator({
    base,
    selectedElement,
    initialDoc,
    onDocChange,
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const mod = isMacPlatform() ? event.metaKey : event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [redo, undo]);

  return (
    <div data-testid="annotator-shell">
      <div
        className="w-full overflow-hidden rounded-[12px] border border-border-strong bg-surface contrast-border"
        style={{ aspectRatio }}
      >
        <AnnotatorCanvas
          base={base}
          doc={doc}
          activeTool={activeTool}
          activeColor={activeColor}
          nextBadgeNum={nextBadgeNum}
          onCommitOp={commitOp}
          onMoveBadge={moveBadge}
          onSelectBadge={setSelectedBadgeId}
          onContextUnavailable={onContextUnavailable}
        />
      </div>

      <AnnotatorToolbar
        activeTool={activeTool}
        canUndo={canUndo}
        canRedo={canRedo}
        canClear={canClear}
        onSelectTool={setActiveTool}
        onUndo={undo}
        onRedo={redo}
        onClear={clear}
        onDone={() => onDone(doc)}
      />

      <StepLinkPicker selectedBadge={selectedBadge} steps={steps} onLinkStep={linkBadge} />
    </div>
  );
}

export default AnnotatorShell;
