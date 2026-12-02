import {
  AlertTriangle,
  Camera,
  Circle,
  Crosshair,
  Info,
  Loader2,
  Pencil,
  Square,
} from "lucide-react";
import type { StatusStripPresentation } from "../state/panel-state";

export interface StatusStripProps {
  readonly status: StatusStripPresentation;
  readonly onAction: (actionKind: NonNullable<StatusStripPresentation["actionKind"]>) => void;
}

function StatusIcon({ status }: { readonly status: StatusStripPresentation }) {
  switch (status.stateId) {
    case "S1":
      return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden="true" />;
    case "S2":
    case "S3":
      return (
        <span
          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-success recording-dot-pulse"
          aria-hidden="true"
        />
      );
    case "S4":
      return <Crosshair className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />;
    case "S5":
      return <Camera className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />;
    case "S16":
      return <Square className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />;
    case "S8":
    case "S10":
    case "S11":
    case "S13":
    case "S14":
      return <AlertTriangle className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />;
    case "S12":
    case "S15":
      return <Info className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />;
    case "S18":
      return <Pencil className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />;
    default:
      return <Circle className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />;
  }
}

export function StatusStrip({ status, onAction }: StatusStripProps) {
  const isAlert = status.severity === "warn" || status.severity === "danger";

  const bgClass =
    status.severity === "success"
      ? "bg-success-bg"
      : status.severity === "warn"
        ? "bg-warn-bg"
        : status.severity === "danger"
          ? "bg-danger-bg"
          : "bg-surface";

  return (
    <div
      data-testid="status-strip"
      data-state-id={status.stateId}
      role={isAlert ? "alert" : "status"}
      className={`flex h-[56px] shrink-0 items-center justify-between gap-2 border-b border-border-strong px-3 min-[360px]:px-4 contrast-border ${bgClass}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <StatusIcon status={status} />
        <p className="line-clamp-2 text-[13px] font-medium leading-[18px] text-text">
          {status.label}
        </p>
      </div>

      {status.actionKind && status.actionLabel ? (
        <button
          type="button"
          onClick={() => onAction(status.actionKind!)}
          className="flex h-[48px] shrink-0 items-center justify-center rounded-[10px] border border-border-strong bg-bg px-3 text-[13px] font-semibold text-text hover:opacity-90 contrast-border"
        >
          {status.actionLabel}
        </button>
      ) : null}
    </div>
  );
}
