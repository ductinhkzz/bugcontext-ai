import { HelpCircle, Settings } from "lucide-react";
import {
  isContextualAlertState,
  type HeaderPillPresentation,
  type StatusStripPresentation,
} from "../state/panel-state";

export interface PanelHeaderProps {
  readonly status?: StatusStripPresentation;
  readonly pill?: HeaderPillPresentation;
  readonly isContextualAlert?: boolean;
  readonly onHeaderAction?: (kind: "stop" | "clear" | "cancel-pick") => void;
  readonly onOpenSettings: () => void;
  readonly onOpenShortcuts: () => void;
  readonly settingsTriggerRef: React.RefObject<HTMLButtonElement | null>;
  readonly shortcutsTriggerRef: React.RefObject<HTMLButtonElement | null>;
}

const DEFAULT_STATUS: StatusStripPresentation = {
  stateId: "S0",
  label: "Not recording",
  severity: "neutral",
};

const DEFAULT_PILL: HeaderPillPresentation = {
  tone: "neutral",
  prefix: "Not recording",
  pulseDot: false,
};

function pillDotClass(pill: HeaderPillPresentation): string {
  switch (pill.tone) {
    case "recording":
      return pill.pulseDot ? "bg-success recording-dot-pulse" : "bg-success";
    case "active":
      return "bg-accent";
    case "paused":
    case "warn":
      return "bg-warn";
    default:
      return "bg-text-muted";
  }
}

export function PanelHeader({
  status = DEFAULT_STATUS,
  pill = DEFAULT_PILL,
  isContextualAlert,
  onHeaderAction,
  onOpenSettings,
  onOpenShortcuts,
  settingsTriggerRef,
  shortcutsTriggerRef,
}: PanelHeaderProps) {
  const contextualAlert = isContextualAlert ?? isContextualAlertState(status.stateId);

  return (
    <header
      data-testid="panel-header"
      className="flex h-[48px] shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface px-2 min-[360px]:px-3"
    >
      <h1 className="sr-only">BugContext AI</h1>

      <div className="flex min-w-0 flex-1 items-center">
        <div
          data-testid={contextualAlert ? undefined : "status-strip"}
          data-state-id={contextualAlert ? undefined : status.stateId}
          role={contextualAlert ? undefined : "status"}
          className="inline-flex h-[36px] min-w-0 max-w-full items-center gap-1.5 rounded-full bg-surface-interactive px-2.5 text-[12px] leading-4"
        >
          <span
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${pillDotClass(pill)}`}
            aria-hidden="true"
          />
          <span
            className={
              pill.hostMono
                ? "shrink-0 font-semibold text-text"
                : "truncate font-semibold text-text"
            }
          >
            {pill.prefix}
          </span>
          {pill.hostMono ? (
            <>
              <span className="shrink-0 text-text-muted" aria-hidden="true">
                ·
              </span>
              <span className="min-w-0 truncate font-mono text-[12px] text-text-muted">
                {pill.hostMono}
              </span>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {pill.headerActionKind && pill.headerActionLabel ? (
          <button
            type="button"
            onClick={() => onHeaderAction?.(pill.headerActionKind!)}
            className="flex h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-[8px] bg-surface-interactive px-2.5 text-[12px] font-semibold text-text transition-colors hover:bg-surface-hover hairline-border"
          >
            {pill.headerActionLabel}
          </button>
        ) : null}
        <button
          ref={settingsTriggerRef}
          type="button"
          onClick={onOpenSettings}
          aria-label="Open settings"
          className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[8px] text-text-muted transition-colors hover:bg-surface-interactive hover:text-text"
        >
          <Settings className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <button
          ref={shortcutsTriggerRef}
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Open keyboard shortcuts"
          className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[8px] text-text-muted transition-colors hover:bg-surface-interactive hover:text-text"
        >
          <HelpCircle className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
