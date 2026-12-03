import type { NetworkFailure } from "@/contracts";
import { renderRedactedText } from "./censor-chip";

export interface NetworkRowProps {
  readonly failure: NetworkFailure;
  readonly index: number;
  readonly onSelect: (failure: NetworkFailure) => void;
}

function stripQueryPath(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, "https://placeholder.local");
    return parsed.pathname || rawUrl;
  } catch {
    const qIdx = rawUrl.indexOf("?");
    return qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  }
}

export function NetworkRow({ failure, index, onSelect }: NetworkRowProps) {
  const displayPath = stripQueryPath(failure.url);

  return (
    <button
      type="button"
      data-testid={`row-network-${index + 1}`}
      onClick={() => onSelect(failure)}
      className="flex h-[56px] w-full shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-bg px-3 text-left transition-colors hover:bg-surface min-[360px]:px-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="shrink-0 font-mono text-[12px] font-semibold text-text">
          {failure.method}
        </span>
        <span className="truncate font-mono text-[13px] font-semibold text-text">
          {renderRedactedText(displayPath)}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {failure.source === "backfill" ? (
          <span className="rounded-full border border-border-subtle bg-surface-interactive px-1.5 py-0.5 text-[11px] font-medium text-text-muted">
            backfill
          </span>
        ) : null}
        <span className="tabular-nums rounded-full border border-border-subtle bg-danger-bg px-2 py-0.5 text-[12px] font-semibold text-danger">
          {failure.status === 0 ? "ERR" : failure.status}
        </span>
        <span className="hidden min-[460px]:inline tabular-nums text-[12px] text-text-muted">
          {Math.round(failure.durationMs)}ms
        </span>
      </div>
    </button>
  );
}
