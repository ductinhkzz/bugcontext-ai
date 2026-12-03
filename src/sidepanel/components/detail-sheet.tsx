import { useRef } from "react";
import { Copy, X } from "lucide-react";
import type { FrameworkContext } from "@/contracts";
import { useDialogFocusTrap } from "../hooks/use-dialog-focus-trap";
import { renderRedactedText } from "./censor-chip";
import type { SelectedDetailItem } from "./capture-list";
import { FrameworkBadge } from "./framework-badge";

export interface DetailSheetProps {
  readonly selected: SelectedDetailItem | null;
  readonly frameworkContext?: FrameworkContext | null | undefined;
  readonly onClose: () => void;
  readonly onCopyItem: (text: string) => void;
}

function serializeDetailForCopy(selected: SelectedDetailItem): string {
  switch (selected.kind) {
    case "step": {
      const s = selected.item;
      return `#${s.seq} [${s.kind}] ${s.target.primary}${s.repeatCount > 1 ? ` (×${s.repeatCount})` : ""}${s.detail ? ` — ${s.detail}` : ""}`;
    }
    case "network": {
      const n = selected.item;
      const lines = [
        `${n.method} ${n.url} → ${n.status} (${Math.round(n.durationMs)} ms, ${n.source})`,
      ];
      if (n.requestBody) lines.push(`requestBody: ${n.requestBody}`);
      if (n.responseBody) lines.push(`responseBody: ${n.responseBody}`);
      return lines.join("\n");
    }
    case "console": {
      const c = selected.item;
      return [`[${c.level}] (×${c.count}) ${c.message}`, ...c.topFrames].join("\n");
    }
  }
}

export function DetailSheet({
  selected,
  frameworkContext = null,
  onClose,
  onCopyItem,
}: DetailSheetProps) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useDialogFocusTrap({
    open: Boolean(selected),
    containerRef: dialogRef,
    initialFocusRef: closeBtnRef,
  });

  if (!selected) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end bg-black/55"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-sheet-title"
        data-testid="detail-sheet"
        className="flex max-h-[82vh] w-full flex-col rounded-t-[12px] border-t border-border-subtle bg-surface text-text"
      >
        <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-border-subtle px-4">
          <h2 id="detail-sheet-title" className="truncate text-[14px] font-semibold">
            {selected.kind === "step"
              ? `Step #${selected.item.seq} · ${selected.item.kind}`
              : selected.kind === "network"
                ? `${selected.item.method} · ${selected.item.status}`
                : `Console ${selected.item.level} · ×${selected.item.count}`}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] border border-border-subtle bg-surface-interactive text-text transition-colors hover:bg-surface-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-[13px] leading-5">
          {selected.kind === "step" ? (
            <>
              <div>
                <p className="text-[12px] font-semibold text-text-muted">Primary selector</p>
                <p className="mt-1 break-all rounded-[8px] border border-border-subtle bg-bg p-2.5 font-mono text-[12px]">
                  {selected.item.target.primary}
                </p>
              </div>
              {selected.item.target.fallbacks.length > 0 ? (
                <div>
                  <p className="text-[12px] font-semibold text-text-muted">Fallbacks</p>
                  <ul className="mt-1 space-y-1 font-mono text-[12px]">
                    {selected.item.target.fallbacks.map((fb) => (
                      <li
                        key={fb}
                        className="break-all rounded-[8px] border border-border-subtle bg-bg px-2.5 py-1.5"
                      >
                        {fb}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <dl className="grid grid-cols-2 gap-2 text-[12px]">
                <div>
                  <dt className="text-text-muted">Tag</dt>
                  <dd className="font-mono font-semibold">{selected.item.target.tag}</dd>
                </div>
                {selected.item.target.role ? (
                  <div>
                    <dt className="text-text-muted">Role</dt>
                    <dd className="font-mono font-semibold">{selected.item.target.role}</dd>
                  </div>
                ) : null}
                {selected.item.target.accessibleName ? (
                  <div className="col-span-2">
                    <dt className="text-text-muted">Accessible name</dt>
                    <dd className="font-medium">{selected.item.target.accessibleName}</dd>
                  </div>
                ) : null}
              </dl>
              <FrameworkBadge framework={frameworkContext} />
            </>
          ) : selected.kind === "network" ? (
            <>
              <div>
                <p className="text-[12px] font-semibold text-text-muted">Redacted URL</p>
                <p className="mt-1 break-all rounded-[8px] border border-border-subtle bg-bg p-2.5 font-mono text-[12px]">
                  {renderRedactedText(selected.item.url)}
                </p>
              </div>
              <div className="flex flex-wrap gap-3 text-[12px]">
                <span>
                  Status:{" "}
                  <strong>
                    {selected.item.status} {selected.item.statusText ?? ""}
                  </strong>
                </span>
                <span>Duration: {Math.round(selected.item.durationMs)} ms</span>
                <span>Source: {selected.item.source}</span>
              </div>
              {Object.keys(selected.item.correlation).length > 0 ? (
                <div>
                  <p className="text-[12px] font-semibold text-text-muted">Correlation headers</p>
                  <div className="mt-1 space-y-1 rounded-[8px] border border-border-subtle bg-bg p-2.5 font-mono text-[12px]">
                    {Object.entries(selected.item.correlation).map(([k, v]) => (
                      <div key={k} className="break-all">
                        <span className="font-semibold">{k}:</span> {renderRedactedText(v)}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              {selected.item.requestBody ? (
                <div>
                  <p className="text-[12px] font-semibold text-text-muted">Request body</p>
                  <pre className="mt-1 whitespace-pre-wrap break-all rounded-[8px] border border-border-subtle bg-bg p-2.5 font-mono text-[12px]">
                    {renderRedactedText(selected.item.requestBody)}
                  </pre>
                </div>
              ) : null}
              {selected.item.responseBody ? (
                <div>
                  <p className="text-[12px] font-semibold text-text-muted">Response body</p>
                  <pre className="mt-1 whitespace-pre-wrap break-all rounded-[8px] border border-border-subtle bg-bg p-2.5 font-mono text-[12px]">
                    {renderRedactedText(selected.item.responseBody)}
                  </pre>
                </div>
              ) : selected.item.bodyOmitted ? (
                <p className="text-[12px] text-text-muted">
                  Body omitted: {selected.item.bodyOmitted}
                </p>
              ) : null}
            </>
          ) : (
            <>
              {selected.item.level === "rejection" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-[6px] border border-border-subtle bg-danger-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-danger">
                    REJECTION
                  </span>
                  {selected.item.rejection?.name ? (
                    <span className="font-mono text-[12px] font-semibold text-text">
                      {selected.item.rejection.name}
                    </span>
                  ) : null}
                  {selected.item.rejection?.nonError ? (
                    <span className="text-[11px] text-text-muted">non-Error rejection</span>
                  ) : null}
                </div>
              ) : null}
              <div>
                <p className="text-[12px] font-semibold text-text-muted">Normalized message</p>
                <p className="mt-1 break-words rounded-[8px] border border-border-subtle bg-bg p-2.5 font-mono text-[12px]">
                  {renderRedactedText(selected.item.message)}
                </p>
              </div>
              {selected.item.topFrames.length > 0 ? (
                <div>
                  <p className="text-[12px] font-semibold text-text-muted">Top stack frames</p>
                  <ul className="mt-1 space-y-1 rounded-[8px] border border-border-subtle bg-bg p-2.5 font-mono text-[12px]">
                    {selected.item.topFrames.map((frame) => (
                      <li key={frame} className="break-all">
                        {renderRedactedText(frame)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <p className="text-[12px] text-text-muted">
                Occurrences: ×{selected.item.count} · First{" "}
                {new Date(selected.item.firstAt).toLocaleTimeString()} · Last{" "}
                {new Date(selected.item.lastAt).toLocaleTimeString()}
              </p>
            </>
          )}
        </div>

        <div className="border-t border-border-subtle p-3">
          <button
            type="button"
            onClick={() => onCopyItem(serializeDetailForCopy(selected))}
            className="flex h-[48px] w-full items-center justify-center gap-2 rounded-[8px] bg-accent text-[14px] font-semibold text-on-accent"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            <span>Copy this item</span>
          </button>
        </div>
      </section>
    </div>
  );
}
