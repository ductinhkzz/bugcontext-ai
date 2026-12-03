import { AlertTriangle, Info, Pencil } from "lucide-react";
import { isContextualAlertState, type StatusStripPresentation } from "../state/panel-state";

export interface StatusStripProps {
  readonly status: StatusStripPresentation;
  readonly onAction: (actionKind: NonNullable<StatusStripPresentation["actionKind"]>) => void;
}

function StatusIcon({ status }: { readonly status: StatusStripPresentation }) {
  switch (status.stateId) {
    case "S12":
    case "S15":
      return <Info className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />;
    case "S18":
      return <Pencil className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />;
    default:
      return <AlertTriangle className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />;
  }
}

export function StatusStrip({ status, onAction }: StatusStripProps) {
  if (!isContextualAlertState(status.stateId)) {
    return null;
  }

  const isAlert = status.severity === "warn" || status.severity === "danger";
  const bgClass =
    status.severity === "danger"
      ? "bg-danger-bg"
      : status.severity === "warn"
        ? "bg-warn-bg"
        : "bg-surface";

  return (
    <div
      data-testid="status-strip"
      data-state-id={status.stateId}
      role={isAlert ? "alert" : "status"}
      className={`flex h-[40px] shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-2 min-[360px]:px-3 ${bgClass}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <StatusIcon status={status} />
        <p className="truncate text-[12px] font-medium leading-4 text-text">{status.label}</p>
      </div>

      {status.actionKind && status.actionLabel ? (
        <button
          type="button"
          onClick={() => onAction(status.actionKind!)}
          className="flex h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-[8px] bg-surface-interactive px-2.5 text-[12px] font-semibold text-text transition-colors hover:bg-surface-hover hairline-border"
        >
          {status.actionLabel}
        </button>
      ) : null}
    </div>
  );
}
