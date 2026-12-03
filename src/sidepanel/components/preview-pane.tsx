import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useRef,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { Camera, Check, Code2, Image as ImageIcon, Pencil } from "lucide-react";
import type {
  AnnotationDoc,
  AnnotationRecord,
  CaptureSession,
  FrameworkContext,
  PromptDocument,
  ScreenshotBase,
} from "@/contracts";
import { formatTrimSummary } from "../state/panel-state";
import { FrameworkBadge } from "./framework-badge";

const LazyAnnotatorShell = lazy(() => import("../annotator/annotator-shell"));

interface AnnotatorErrorBoundaryProps {
  readonly children: ReactNode;
  readonly onDegraded: () => void;
}

interface AnnotatorErrorBoundaryState {
  readonly hasError: boolean;
}

class AnnotatorErrorBoundary extends Component<
  AnnotatorErrorBoundaryProps,
  AnnotatorErrorBoundaryState
> {
  override state: AnnotatorErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AnnotatorErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    this.props.onDegraded();
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

function AnnotatorLoadingSkeleton({ aspectRatio }: { readonly aspectRatio: string }) {
  return (
    <div aria-busy="true" aria-label="Loading screenshot annotator">
      <div
        className="flex w-full items-center justify-center rounded-[12px] border border-border-subtle bg-surface text-[13px] font-medium text-text-muted"
        style={{ aspectRatio }}
      >
        Loading annotator…
      </div>
      <div className="mt-2 h-[104px] rounded-[10px] border border-border-subtle bg-surface" />
      <div className="mt-2 h-[48px] rounded-[10px] border border-border-subtle bg-surface" />
    </div>
  );
}

export interface PreviewPaneProps {
  readonly session: CaptureSession | null;
  readonly promptDoc: PromptDocument | null;
  readonly frameworkContext: FrameworkContext | null;
  readonly includeFrameworkContext: boolean;
  readonly enablePlaywrightExport: boolean;
  readonly screenshotBase: ScreenshotBase | null;
  readonly annotationRecord: AnnotationRecord | null;
  readonly isAnnotating: boolean;
  readonly annotatorDegraded: boolean;
  readonly includeScreenshot: boolean;
  readonly onToggleIncludeScreenshot: () => void;
  readonly onTakeScreenshot: () => void;
  readonly onToggleAnnotate: () => void;
  readonly onExitAnnotator: () => void;
  readonly onAnnotatorDocChange: (doc: AnnotationDoc) => void;
  readonly onAnnotatorDone: (doc: AnnotationDoc) => void;
  readonly onAnnotatorDegraded: () => void;
  readonly onCopyPlaywright: () => void;
  readonly onCopyImage: () => void;
  readonly showCopyImageButton: boolean;
  readonly isCapturing: boolean;
  readonly canCapture: boolean;
}

export function PreviewPane({
  session,
  promptDoc,
  frameworkContext,
  includeFrameworkContext,
  enablePlaywrightExport,
  screenshotBase,
  annotationRecord,
  isAnnotating,
  annotatorDegraded,
  includeScreenshot,
  onToggleIncludeScreenshot,
  onTakeScreenshot,
  onToggleAnnotate,
  onExitAnnotator,
  onAnnotatorDocChange,
  onAnnotatorDone,
  onAnnotatorDegraded,
  onCopyPlaywright,
  onCopyImage,
  showCopyImageButton,
  isCapturing,
  canCapture,
}: PreviewPaneProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (isAnnotating && panelRef.current) {
      panelRef.current.scrollTop = 0;
    }
  }, [isAnnotating]);

  const screenshot = session?.screenshot;
  const trimLine = formatTrimSummary(promptDoc);
  const aspectRatio = screenshot ? `${screenshot.width} / ${screenshot.height}` : "16 / 10";

  const isLocked = Boolean(annotationRecord?.locked);
  const canAnnotate = Boolean(screenshot && screenshotBase && !isLocked && !isCapturing);
  const canCopyPlaywright = Boolean(enablePlaywrightExport && session && session.steps.length > 0);

  return (
    <div
      ref={panelRef}
      id="tabpanel-preview"
      role="tabpanel"
      aria-labelledby="tab-preview"
      className="flex-1 min-h-[120px] overflow-y-auto p-3 min-[360px]:p-4"
    >
      {annotatorDegraded ? (
        <div
          data-testid="annotator-degraded"
          role="alert"
          className="flex w-full flex-col items-center justify-center gap-2 rounded-[12px] border border-border-subtle bg-surface p-4 text-center"
          style={{ aspectRatio }}
        >
          <p className="text-[13px] font-medium text-warn">
            ⚠ Annotator unavailable — your screenshot and prompt are unaffected
          </p>
          <button
            type="button"
            onClick={onExitAnnotator}
            className="flex h-[48px] min-w-[48px] items-center rounded-[8px] border border-border-subtle bg-surface-interactive px-4 text-[13px] font-semibold text-text transition-colors hover:bg-surface-hover"
          >
            Back to preview
          </button>
        </div>
      ) : isAnnotating && screenshotBase && session ? (
        <AnnotatorErrorBoundary onDegraded={onAnnotatorDegraded}>
          <Suspense fallback={<AnnotatorLoadingSkeleton aspectRatio={aspectRatio} />}>
            <LazyAnnotatorShell
              base={screenshotBase}
              steps={session.steps}
              selectedElement={session.selectedElement}
              initialDoc={annotationRecord?.doc}
              aspectRatio={aspectRatio}
              onDocChange={onAnnotatorDocChange}
              onDone={onAnnotatorDone}
              onContextUnavailable={onAnnotatorDegraded}
            />
          </Suspense>
        </AnnotatorErrorBoundary>
      ) : (
        <div
          className="w-full overflow-hidden rounded-[12px] border border-border-subtle bg-surface"
          style={{ aspectRatio }}
        >
          {isCapturing ? (
            <div className="flex h-full w-full items-center justify-center text-[13px] font-medium text-text-muted">
              Capturing annotated screenshot…
            </div>
          ) : screenshot ? (
            <img
              src={screenshot.pngDataUrl}
              alt={
                screenshot.highlight
                  ? `Annotated screenshot highlighting ${screenshot.highlight.label}`
                  : "Captured tab screenshot"
              }
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-border-subtle p-4 text-center">
              <ImageIcon className="h-6 w-6 text-text-muted" aria-hidden="true" />
              <p className="text-[13px] text-text-muted">
                No screenshot yet. Pick an element, then take one.
              </p>
              <button
                type="button"
                disabled={!canCapture}
                onClick={onTakeScreenshot}
                className="flex h-[48px] min-w-[48px] items-center gap-2 rounded-[8px] border border-border-subtle bg-surface-interactive px-4 text-[13px] font-semibold text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Take screenshot</span>
              </button>
            </div>
          )}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={includeScreenshot}
          onClick={onToggleIncludeScreenshot}
          className="flex h-[48px] min-w-[48px] items-center gap-2 rounded-[8px] border border-border-subtle bg-surface-interactive px-3 text-[13px] font-medium text-text transition-colors hover:bg-surface-hover"
        >
          <span
            aria-hidden="true"
            className={`flex h-5 w-5 items-center justify-center rounded border border-border-subtle ${
              includeScreenshot ? "bg-accent text-on-accent" : "bg-bg"
            }`}
          >
            {includeScreenshot ? <Check className="h-3.5 w-3.5" /> : null}
          </span>
          <span>Include screenshot</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="btn-annotate"
            aria-label={isAnnotating ? "Exit screenshot annotator" : "Annotate screenshot"}
            aria-disabled={!canAnnotate && !isAnnotating}
            disabled={!canAnnotate && !isAnnotating}
            title={isLocked ? "Locked after redacted export" : undefined}
            onClick={onToggleAnnotate}
            className={`flex h-[48px] min-w-[48px] items-center gap-1.5 rounded-[8px] border border-border-subtle px-3 text-[13px] font-semibold transition-colors disabled:opacity-50 ${
              isAnnotating
                ? "bg-accent text-on-accent"
                : "bg-surface-interactive text-text hover:bg-surface-hover"
            }`}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            <span>{isAnnotating ? "Done" : "Annotate"}</span>
          </button>

          {showCopyImageButton && screenshot ? (
            <button
              type="button"
              data-testid="btn-copy-image"
              onClick={onCopyImage}
              className="flex h-[48px] min-w-[48px] items-center gap-1.5 rounded-[8px] border border-border-subtle bg-surface-interactive px-3 text-[13px] font-semibold text-text transition-colors hover:bg-surface-hover"
            >
              Copy image
            </button>
          ) : null}

          <button
            type="button"
            disabled={!canCapture || isCapturing}
            onClick={onTakeScreenshot}
            className="flex h-[48px] min-w-[48px] items-center gap-1.5 rounded-[8px] border border-border-subtle bg-surface-interactive px-3 text-[13px] font-semibold text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            <span>{screenshot ? "Retake" : "Capture"}</span>
          </button>
        </div>
      </div>

      <div className="mt-2 flex h-[48px] items-center">
        <button
          type="button"
          data-testid="btn-copy-playwright"
          aria-label="Copy Playwright .spec.ts"
          aria-disabled={!canCopyPlaywright}
          disabled={!canCopyPlaywright}
          title={
            !enablePlaywrightExport
              ? "Enable Playwright export in Settings"
              : (session?.steps.length ?? 0) === 0
                ? "Capture at least one step first"
                : "Copy Playwright .spec.ts to clipboard"
          }
          onClick={onCopyPlaywright}
          className="flex h-[48px] w-full items-center justify-center gap-1.5 rounded-[8px] border border-border-subtle bg-surface-interactive px-3 text-[13px] font-semibold text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
        >
          <Code2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Copy Playwright .spec.ts</span>
        </button>
      </div>

      {screenshot ? (
        <p className="mt-2 text-[12px] leading-4 text-text-muted">
          Screenshots can show private data. Check the preview before sharing.
        </p>
      ) : null}

      {includeFrameworkContext ? <FrameworkBadge framework={frameworkContext} /> : null}

      <div className="mt-3 flex items-center justify-between text-[12px] text-text-muted">
        <span className="font-mono font-semibold text-text">bug-prompt.md</span>
        <span className="tabular-nums">≈{promptDoc?.estimatedTokens ?? 0} tok</span>
      </div>

      {trimLine ? <p className="mt-1 text-[12px] font-medium text-warn">{trimLine}</p> : null}

      <pre
        tabIndex={0}
        aria-label="Compiled bug prompt markdown preview"
        className="mt-2 whitespace-pre-wrap break-words rounded-[12px] border border-border-subtle bg-surface p-3 font-mono text-[12px] leading-5 text-text"
      >
        {promptDoc?.markdown ?? "# No capture data yet"}
      </pre>
    </div>
  );
}
