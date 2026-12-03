import {
  Camera,
  Check,
  Copy,
  Crosshair,
  Download,
  Image as ImageIcon,
  ShieldCheck,
} from "lucide-react";
import { isMacPlatform } from "../hooks/use-panel-shortcuts";
import { PlaywrightCopyMenu } from "./playwright-copy-menu";

export interface ActionFooterProps {
  readonly canInteractWithPage: boolean;
  readonly hasData: boolean;
  readonly hasSteps?: boolean | undefined;
  readonly isPicking: boolean;
  readonly isCapturing: boolean;
  readonly copyDone: boolean;
  readonly copyRejected: boolean;
  readonly redactionTotal?: number | undefined;
  readonly estimatedTokens: number;
  readonly tokenBudget: number;
  readonly overBudget: boolean;
  readonly includeScreenshot: boolean;
  readonly hasScreenshot: boolean;
  readonly enablePlaywrightExport?: boolean | undefined;
  readonly onTogglePick: () => void;
  readonly onCaptureScreenshot: () => void;
  readonly onCopyPrompt: () => void;
  readonly onExportZip: () => void;
  readonly onToggleIncludeScreenshot: () => void;
  readonly onTogglePlaywrightExport?: (() => void) | undefined;
  readonly onCopyPlaywright?: (() => void) | undefined;
}

const NOOP = (): void => {};

export function ActionFooter({
  canInteractWithPage,
  hasData,
  hasSteps,
  isPicking,
  isCapturing,
  copyDone,
  copyRejected,
  redactionTotal = 0,
  estimatedTokens,
  tokenBudget,
  overBudget,
  includeScreenshot,
  hasScreenshot,
  enablePlaywrightExport = false,
  onTogglePick,
  onCaptureScreenshot,
  onCopyPrompt,
  onExportZip,
  onToggleIncludeScreenshot,
  onTogglePlaywrightExport = NOOP,
  onCopyPlaywright = NOOP,
}: ActionFooterProps) {
  const mac = isMacPlatform();
  const copyShortcutLabel = mac ? "⌘⏎" : "Ctrl+⏎";
  const effectiveHasSteps = hasSteps ?? hasData;

  return (
    <div className="box-content flex h-[96px] shrink-0 flex-col border-t border-border-subtle bg-surface px-2 min-[360px]:px-3 contrast-border">
      {/* Row 1: 40px Utility Bar */}
      <div className="flex h-[40px] shrink-0 items-center justify-between gap-2">
        <div
          data-testid="trust-bar"
          className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-text-muted"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
          <span className="truncate">
            <span className="max-[359px]:hidden">Local only · </span>
            <span className="min-[360px]:hidden">Local · </span>
            <span data-testid="redaction-count" className="tabular-nums font-semibold text-text">
              {redactionTotal}
            </span>
            <span className="max-[359px]:hidden"> secrets redacted</span>
            <span className="min-[360px]:hidden"> red</span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            data-testid="token-meter"
            className={`font-mono tabular-nums whitespace-nowrap text-[11px] font-medium ${
              overBudget ? "font-semibold text-warn" : "text-text-muted"
            }`}
            title={`Estimated ${estimatedTokens} of ${tokenBudget} token budget`}
          >
            ~{estimatedTokens >= 1000 ? `${(estimatedTokens / 1000).toFixed(1)}k` : estimatedTokens}{" "}
            tok
            {overBudget ? " trimmed" : ""}
          </span>

          <button
            type="button"
            data-testid="chip-include-screenshot"
            role="switch"
            aria-checked={includeScreenshot}
            aria-label="Include screenshot in copy and export"
            onClick={onToggleIncludeScreenshot}
            className={`flex h-[36px] min-w-[36px] shrink-0 items-center justify-center gap-1 rounded-[8px] px-2 text-[11px] font-semibold hairline-border contrast-border transition-colors ${
              includeScreenshot && hasScreenshot
                ? "bg-surface-interactive text-text hover:bg-surface-hover"
                : "bg-bg text-text-muted hover:bg-surface-hover"
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="max-[359px]:hidden">{includeScreenshot ? "Incl. ✓" : "Off"}</span>
            <span className="min-[360px]:hidden">{includeScreenshot ? "✓" : "Off"}</span>
          </button>
        </div>
      </div>

      {/* Row 2: 56px Action Dock */}
      <div className="flex h-[56px] shrink-0 items-center gap-1 min-[360px]:gap-1.5">
        <button
          type="button"
          data-testid="btn-pick"
          aria-label={isPicking ? "Cancel element pick" : "Pick element"}
          aria-pressed={isPicking}
          disabled={!canInteractWithPage}
          onClick={onTogglePick}
          className={`flex h-[44px] min-w-[36px] shrink-0 items-center justify-center gap-1 rounded-[10px] px-2 text-[12px] font-semibold hairline-border contrast-border transition-colors disabled:opacity-50 ${
            isPicking
              ? "bg-accent text-on-accent"
              : "bg-surface-interactive text-text hover:bg-surface-hover"
          }`}
        >
          <Crosshair className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="max-[459px]:hidden">{isPicking ? "Cancel" : "Pick"}</span>
        </button>

        <button
          type="button"
          data-testid="btn-screenshot"
          aria-label="Capture screenshot"
          disabled={!canInteractWithPage || isCapturing}
          onClick={onCaptureScreenshot}
          className="flex h-[44px] min-w-[36px] shrink-0 items-center justify-center gap-1 rounded-[10px] bg-surface-interactive px-2 text-[12px] font-semibold text-text hairline-border contrast-border transition-colors hover:bg-surface-hover disabled:opacity-50"
        >
          <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="max-[459px]:hidden">{isCapturing ? "Wait…" : "Shot"}</span>
        </button>

        <button
          type="button"
          data-testid="btn-export-zip"
          aria-label="Export .zip"
          aria-disabled={!hasData}
          onClick={onExportZip}
          className={`flex h-[44px] min-w-[36px] shrink-0 items-center justify-center gap-1 rounded-[10px] px-2 text-[12px] font-semibold hairline-border contrast-border transition-colors ${
            copyRejected
              ? "bg-accent text-on-accent"
              : "bg-surface-interactive text-text hover:bg-surface-hover"
          } ${!hasData ? "opacity-50" : ""}`}
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="max-[459px]:hidden">Export</span>
        </button>

        <button
          type="button"
          data-testid="btn-copy-prompt"
          aria-disabled={!hasData}
          onClick={onCopyPrompt}
          className={`grid h-[44px] min-w-0 flex-1 place-items-center overflow-hidden rounded-[10px] px-2 text-[13px] font-semibold contrast-border transition-colors ${
            copyDone
              ? "bg-success text-on-accent"
              : hasData
                ? "bg-accent text-on-accent"
                : "bg-surface-interactive text-text-muted opacity-70"
          }`}
        >
          <span
            aria-hidden={copyDone}
            className={`col-start-1 row-start-1 flex min-w-0 max-w-full items-center justify-center gap-1.5 whitespace-nowrap ${
              copyDone ? "invisible" : "visible"
            }`}
          >
            <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Copy AI Prompt</span>
            <span className="max-[359px]:hidden shrink-0 font-mono text-[11px] opacity-90">
              {copyShortcutLabel}
            </span>
          </span>
          <span
            aria-hidden={!copyDone}
            className={`col-start-1 row-start-1 flex min-w-0 max-w-full items-center justify-center gap-1.5 whitespace-nowrap ${
              copyDone ? "visible" : "invisible"
            }`}
          >
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Copied!</span>
          </span>
        </button>

        <PlaywrightCopyMenu
          enablePlaywrightExport={enablePlaywrightExport}
          hasSteps={effectiveHasSteps}
          onTogglePlaywrightExport={onTogglePlaywrightExport}
          onCopyPlaywright={onCopyPlaywright}
        />
      </div>
    </div>
  );
}
