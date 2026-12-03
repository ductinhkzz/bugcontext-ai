import { Camera, Crosshair } from "lucide-react";
import { isMacPlatform } from "../hooks/use-panel-shortcuts";

export interface UnifiedEmptyStateProps {
  readonly tab: "steps" | "network" | "console";
  readonly canInteractWithPage: boolean;
  readonly isPicking: boolean;
  readonly isCapturing: boolean;
  readonly onQuickPick: () => void;
  readonly onQuickScreenshot: () => void;
}

const TAB_COPY: Record<
  UnifiedEmptyStateProps["tab"],
  { readonly title: string; readonly body: string }
> = {
  steps: {
    title: "Ready to capture",
    body: "Reproduce the bug on the page. Clicks, failed requests, and console errors appear here automatically.",
  },
  network: {
    title: "No failed requests yet",
    body: "No failed requests yet. Only 4xx/5xx and network errors are captured.",
  },
  console: {
    title: "No console errors yet",
    body: "No console errors yet. Duplicates are merged into one row with a count.",
  },
};

export function UnifiedEmptyState({
  tab,
  canInteractWithPage,
  isPicking,
  isCapturing,
  onQuickPick,
  onQuickScreenshot,
}: UnifiedEmptyStateProps) {
  const copy = TAB_COPY[tab];
  const modHint = isMacPlatform() ? "⌘↵" : "Ctrl+Enter";

  return (
    <section
      data-testid="unified-empty-state"
      aria-label={copy.title}
      className="m-3 rounded-[12px] border border-border-subtle bg-surface p-4 text-text min-[360px]:m-4"
    >
      <h2 className="text-[14px] font-semibold leading-5 text-text">{copy.title}</h2>
      <p className="mt-1.5 text-[13px] leading-5 text-text-muted">{copy.body}</p>

      {tab === "steps" ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="empty-quick-pick"
              disabled={!canInteractWithPage}
              onClick={onQuickPick}
              className={`flex h-[36px] items-center gap-1.5 rounded-[8px] border border-border-subtle px-3 text-[12px] font-semibold transition-colors disabled:opacity-50 ${
                isPicking
                  ? "bg-accent text-on-accent"
                  : "bg-surface-interactive text-text hover:bg-surface-hover"
              }`}
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isPicking ? "Cancel pick" : "Pick Element"}</span>
            </button>

            <button
              type="button"
              data-testid="empty-quick-shot"
              disabled={!canInteractWithPage || isCapturing}
              onClick={onQuickScreenshot}
              className="flex h-[36px] items-center gap-1.5 rounded-[8px] border border-border-subtle bg-surface-interactive px-3 text-[12px] font-semibold text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
            >
              <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isCapturing ? "Capturing…" : "Capture Screenshot"}</span>
            </button>
          </div>

          <p className="mt-3 text-[12px] leading-4 text-text-muted">
            Press{" "}
            <kbd className="rounded-[6px] border border-border-subtle bg-surface-interactive px-1.5 py-0.5 font-mono text-[11px] font-semibold text-text">
              {modHint}
            </kbd>{" "}
            anytime to copy AI prompt.
          </p>
        </>
      ) : null}
    </section>
  );
}
