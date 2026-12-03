import { AlertCircle, AlertTriangle } from "lucide-react";
import type { ConsoleIssue } from "@/contracts";
import { renderRedactedText } from "./censor-chip";

export interface ConsoleRowProps {
  readonly issue: ConsoleIssue;
  readonly index: number;
  readonly onSelect: (issue: ConsoleIssue) => void;
}

export function ConsoleRow({ issue, index, onSelect }: ConsoleRowProps) {
  const isWarn = issue.level === "warn";
  const isRejection = issue.level === "rejection";

  return (
    <button
      type="button"
      data-testid={`row-console-${index + 1}`}
      onClick={() => onSelect(issue)}
      className="flex h-[56px] w-full shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-bg px-3 text-left transition-colors hover:bg-surface min-[360px]:px-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {isWarn ? (
          <AlertTriangle className="h-4 w-4 shrink-0 text-warn" aria-label="Warning" />
        ) : (
          <AlertCircle className="h-4 w-4 shrink-0 text-danger" aria-label={issue.level} />
        )}
        {isRejection ? (
          <span
            data-testid="rejection-badge"
            className="shrink-0 rounded-[6px] border border-border-subtle bg-danger-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-danger"
          >
            REJECTION
          </span>
        ) : null}
        <span className="truncate text-[13px] font-semibold text-text">
          {renderRedactedText(issue.message)}
        </span>
      </div>

      <span className="tabular-nums shrink-0 rounded-full border border-border-subtle bg-surface-interactive px-2 py-0.5 text-[12px] font-semibold text-text">
        ×{issue.count}
      </span>
    </button>
  );
}
