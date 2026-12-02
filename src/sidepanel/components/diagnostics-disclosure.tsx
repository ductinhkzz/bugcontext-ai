import { useState } from "react";
import { ChevronDown, ChevronRight, Copy } from "lucide-react";
import type { SessionHealth } from "@/contracts";

export interface DiagnosticsDisclosureProps {
  readonly health: SessionHealth | undefined;
  readonly onCopyDiagnostics: (payload: string) => void;
}

export function DiagnosticsDisclosure({ health, onCopyDiagnostics }: DiagnosticsDisclosureProps) {
  const [open, setOpen] = useState(false);

  const summary = {
    eventsCaptured: health?.eventsCaptured ?? 0,
    eventsDropped: health?.eventsDropped ?? 0,
    hookErrors: health?.hookErrors ?? 0,
    invalidBridgeMessages: health?.invalidBridgeMessages ?? 0,
    injectionFailures: health?.injectionFailures ?? 0,
    quotaEvictions: health?.quotaEvictions ?? 0,
    recentErrors: health?.recentErrors ?? [],
  };

  return (
    <div className="rounded-[10px] border border-border-strong bg-surface p-2 contrast-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-[48px] w-full items-center justify-between px-2 text-[14px] font-semibold text-text"
      >
        <span>Diagnostics</span>
        {open ? (
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {open ? (
        <div className="space-y-2 border-t border-border-strong px-2 pt-2 text-[12px]">
          <dl className="grid grid-cols-2 gap-1.5 text-text-muted">
            <div>
              <dt>Captured</dt>
              <dd className="tabular-nums font-semibold text-text">{summary.eventsCaptured}</dd>
            </div>
            <div>
              <dt>Dropped</dt>
              <dd className="tabular-nums font-semibold text-text">{summary.eventsDropped}</dd>
            </div>
            <div>
              <dt>Hook errors</dt>
              <dd className="tabular-nums font-semibold text-text">{summary.hookErrors}</dd>
            </div>
            <div>
              <dt>Quota evictions</dt>
              <dd className="tabular-nums font-semibold text-text">{summary.quotaEvictions}</dd>
            </div>
          </dl>

          {summary.recentErrors.length > 0 ? (
            <ul className="max-h-32 space-y-1 overflow-y-auto rounded bg-bg p-2 font-mono text-[11px]">
              {summary.recentErrors.map((err, idx) => (
                <li key={`${err.at}-${idx}`} className="break-words">
                  [{err.code}] {err.message}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">No internal errors recorded.</p>
          )}

          <button
            type="button"
            onClick={() => onCopyDiagnostics(JSON.stringify(summary, null, 2))}
            className="flex h-[48px] w-full items-center justify-center gap-1.5 rounded-[10px] border border-border-strong bg-bg text-[13px] font-semibold text-text contrast-border"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            <span>Copy diagnostics</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
