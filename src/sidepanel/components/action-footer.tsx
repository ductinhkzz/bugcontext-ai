import { Camera, Check, Copy, Crosshair, Download, Image as ImageIcon } from "lucide-react";
import { isMacPlatform } from "../hooks/use-panel-shortcuts";

export interface ActionFooterProps {
  readonly canInteractWithPage: boolean;
  readonly hasData: boolean;
  readonly isPicking: boolean;
  readonly isCapturing: boolean;
  readonly copyDone: boolean;
  readonly copyRejected: boolean;
  readonly estimatedTokens: number;
  readonly tokenBudget: number;
  readonly overBudget: boolean;
  readonly includeScreenshot: boolean;
  readonly hasScreenshot: boolean;
  readonly onTogglePick: () => void;
  readonly onCaptureScreenshot: () => void;
  readonly onCopyPrompt: () => void;
  readonly onExportZip: () => void;
  readonly onToggleIncludeScreenshot: () => void;
}

export function ActionFooter({
  canInteractWithPage,
  hasData,
  isPicking,
  isCapturing,
  copyDone,
  copyRejected,
  estimatedTokens,
  tokenBudget,
  overBudget,
  includeScreenshot,
  hasScreenshot,
  onTogglePick,
  onCaptureScreenshot,
  onCopyPrompt,
  onExportZip,
  onToggleIncludeScreenshot,
}: ActionFooterProps) {
  const mac = isMacPlatform();
  const copyShortcutLabel = mac ? "⌘⏎" : "Ctrl+⏎";

  return (
    <div className="box-content flex h-[168px] shrink-0 flex-col gap-2 border-t border-border-strong bg-bg px-3 py-0 min-[360px]:px-4 contrast-border">
      {/* Row A: 48px */}
      <div className="grid h-[48px] shrink-0 grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="btn-pick"
          aria-label={isPicking ? "Cancel element pick" : "Pick element"}
          aria-pressed={isPicking}
          disabled={!canInteractWithPage}
          onClick={onTogglePick}
          className={`flex h-[48px] items-center justify-center gap-1.5 rounded-[10px] border border-border-strong px-2 text-[14px] font-semibold disabled:opacity-50 contrast-border ${
            isPicking ? "bg-accent text-on-accent" : "bg-surface text-text"
          }`}
        >
          <Crosshair className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate max-[359px]:hidden">
            {isPicking ? "Cancel pick" : "Pick element"}
          </span>
          <span className="truncate min-[360px]:hidden">{isPicking ? "Cancel" : "Pick"}</span>
        </button>

        <button
          type="button"
          data-testid="btn-screenshot"
          aria-label="Capture screenshot"
          disabled={!canInteractWithPage || isCapturing}
          onClick={onCaptureScreenshot}
          className="flex h-[48px] items-center justify-center gap-1.5 rounded-[10px] border border-border-strong bg-surface px-2 text-[14px] font-semibold text-text disabled:opacity-50 contrast-border"
        >
          <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate max-[359px]:hidden">
            {isCapturing ? "Capturing…" : "Screenshot"}
          </span>
          <span className="truncate min-[360px]:hidden">{isCapturing ? "Wait…" : "Shot"}</span>
        </button>
      </div>

      {/* Row B: 56px Primary */}
      <button
        type="button"
        data-testid="btn-copy-prompt"
        aria-disabled={!hasData}
        onClick={onCopyPrompt}
        className={`flex h-[56px] w-full shrink-0 items-center justify-center gap-2 rounded-[10px] border border-border-strong px-4 text-[15px] font-semibold transition-colors contrast-border ${
          copyDone
            ? "bg-success text-on-accent"
            : hasData
              ? "bg-accent text-on-accent"
              : "bg-surface text-text-muted opacity-70"
        }`}
      >
        {copyDone ? (
          <>
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>✓ Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Copy AI Prompt</span>
            <span className="ml-1 font-mono text-[12px] opacity-90">{copyShortcutLabel}</span>
          </>
        )}
      </button>

      {/* Row C: 48px */}
      <div className="flex h-[48px] shrink-0 items-center justify-between gap-2">
        <button
          type="button"
          data-testid="btn-export-zip"
          aria-disabled={!hasData}
          onClick={onExportZip}
          className={`flex h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1.5 rounded-[10px] border px-2.5 text-[13px] font-semibold contrast-border ${
            copyRejected
              ? "border-accent bg-accent text-on-accent"
              : "border-border-strong bg-surface text-text"
          } ${!hasData ? "opacity-50" : ""}`}
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Export .zip</span>
        </button>

        <span
          data-testid="token-meter"
          className={`tabular-nums truncate text-[12px] font-medium ${
            overBudget ? "text-warn font-semibold" : "text-text-muted"
          }`}
          title={`Estimated ${estimatedTokens} of ${tokenBudget} token budget`}
        >
          <span className="max-[359px]:hidden">
            ≈{estimatedTokens.toLocaleString()} / {tokenBudget.toLocaleString()} tok
          </span>
          <span className="min-[360px]:hidden">
            ≈{estimatedTokens >= 1000 ? `${(estimatedTokens / 1000).toFixed(1)}k` : estimatedTokens}{" "}
            tok
          </span>
          {overBudget ? " trimmed" : ""}
        </span>

        <button
          type="button"
          data-testid="chip-include-screenshot"
          role="switch"
          aria-checked={includeScreenshot}
          aria-label="Include screenshot in copy and export"
          onClick={onToggleIncludeScreenshot}
          className={`flex h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1 rounded-[10px] border border-border-strong px-2.5 text-[12px] font-semibold contrast-border ${
            includeScreenshot && hasScreenshot ? "bg-surface text-text" : "bg-bg text-text-muted"
          }`}
        >
          <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="max-[359px]:hidden">{includeScreenshot ? "Incl. ✓" : "Off"}</span>
          <span className="min-[360px]:hidden">{includeScreenshot ? "✓" : "Off"}</span>
        </button>
      </div>
    </div>
  );
}
