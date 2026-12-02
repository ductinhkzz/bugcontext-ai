import { Camera, Check, Image as ImageIcon } from "lucide-react";
import type { CaptureSession, PromptDocument } from "@/contracts";
import { formatTrimSummary } from "../state/panel-state";

export interface PreviewPaneProps {
  readonly session: CaptureSession | null;
  readonly promptDoc: PromptDocument | null;
  readonly includeScreenshot: boolean;
  readonly onToggleIncludeScreenshot: () => void;
  readonly onTakeScreenshot: () => void;
  readonly onCopyImage: () => void;
  readonly showCopyImageButton: boolean;
  readonly isCapturing: boolean;
  readonly canCapture: boolean;
}

export function PreviewPane({
  session,
  promptDoc,
  includeScreenshot,
  onToggleIncludeScreenshot,
  onTakeScreenshot,
  onCopyImage,
  showCopyImageButton,
  isCapturing,
  canCapture,
}: PreviewPaneProps) {
  const screenshot = session?.screenshot;
  const trimLine = formatTrimSummary(promptDoc);

  return (
    <div
      id="tabpanel-preview"
      role="tabpanel"
      aria-labelledby="tab-preview"
      className="flex-1 min-h-[120px] overflow-y-auto p-3 min-[360px]:p-4"
    >
      <div className="w-full overflow-hidden rounded-[12px] border border-border-strong bg-surface aspect-[16/10] contrast-border">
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
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 border-2 border-dashed border-border-strong p-4 text-center">
            <ImageIcon className="h-6 w-6 text-text-muted" aria-hidden="true" />
            <p className="text-[13px] text-text-muted">
              No screenshot yet. Pick an element, then take one.
            </p>
            <button
              type="button"
              disabled={!canCapture}
              onClick={onTakeScreenshot}
              className="flex h-[48px] items-center gap-2 rounded-[10px] border border-border-strong bg-bg px-4 text-[13px] font-semibold text-text disabled:opacity-50 contrast-border"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Take screenshot</span>
            </button>
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={includeScreenshot}
          onClick={onToggleIncludeScreenshot}
          className="flex h-[48px] items-center gap-2 rounded-[10px] border border-border-strong bg-surface px-3 text-[13px] font-medium text-text contrast-border"
        >
          <span
            aria-hidden="true"
            className={`flex h-5 w-5 items-center justify-center rounded border border-border-strong ${
              includeScreenshot ? "bg-accent text-on-accent" : "bg-bg"
            }`}
          >
            {includeScreenshot ? <Check className="h-3.5 w-3.5" /> : null}
          </span>
          <span>Include screenshot</span>
        </button>

        <div className="flex items-center gap-2">
          {showCopyImageButton && screenshot ? (
            <button
              type="button"
              data-testid="btn-copy-image"
              onClick={onCopyImage}
              className="flex h-[48px] items-center gap-1.5 rounded-[10px] border border-border-strong bg-surface px-3 text-[13px] font-semibold text-text contrast-border"
            >
              Copy image
            </button>
          ) : null}
          <button
            type="button"
            disabled={!canCapture || isCapturing}
            onClick={onTakeScreenshot}
            className="flex h-[48px] items-center gap-1.5 rounded-[10px] border border-border-strong bg-surface px-3 text-[13px] font-semibold text-text disabled:opacity-50 contrast-border"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            <span>{screenshot ? "Retake" : "Capture"}</span>
          </button>
        </div>
      </div>

      {screenshot ? (
        <p className="mt-2 text-[12px] leading-4 text-text-muted">
          Screenshots can show private data. Check the preview before sharing.
        </p>
      ) : null}

      <div className="mt-3 flex items-center justify-between text-[12px] text-text-muted">
        <span className="font-mono font-semibold text-text">bug-prompt.md</span>
        <span className="tabular-nums">≈{promptDoc?.estimatedTokens ?? 0} tok</span>
      </div>

      {trimLine ? <p className="mt-1 text-[12px] font-medium text-warn">{trimLine}</p> : null}

      <pre
        tabIndex={0}
        aria-label="Compiled bug prompt markdown preview"
        className="mt-2 whitespace-pre-wrap break-words rounded-[10px] border border-border-strong bg-surface p-3 font-mono text-[12px] leading-5 text-text contrast-border"
      >
        {promptDoc?.markdown ?? "# No capture data yet"}
      </pre>
    </div>
  );
}
