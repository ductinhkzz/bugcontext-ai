import { HelpCircle, Settings, ShieldCheck } from "lucide-react";

export interface PanelHeaderProps {
  readonly onOpenSettings: () => void;
  readonly onOpenShortcuts: () => void;
  readonly settingsTriggerRef: React.RefObject<HTMLButtonElement | null>;
  readonly shortcutsTriggerRef: React.RefObject<HTMLButtonElement | null>;
}

export function PanelHeader({
  onOpenSettings,
  onOpenShortcuts,
  settingsTriggerRef,
  shortcutsTriggerRef,
}: PanelHeaderProps) {
  return (
    <header
      data-testid="panel-header"
      className="flex h-[56px] shrink-0 items-center justify-between border-b border-border-strong bg-bg px-3 min-[360px]:px-4 contrast-border"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent"
          aria-hidden="true"
        >
          <ShieldCheck className="h-4 w-4" />
        </span>
        <h1 className="truncate text-[15px] font-semibold leading-5 text-text">BugContext AI</h1>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          ref={settingsTriggerRef}
          type="button"
          onClick={onOpenSettings}
          aria-label="Open settings"
          className="flex h-[48px] w-[48px] items-center justify-center rounded-[10px] border border-border-strong bg-surface text-text hover:opacity-90 contrast-border"
        >
          <Settings className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          ref={shortcutsTriggerRef}
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Open keyboard shortcuts"
          className="flex h-[48px] w-[48px] items-center justify-center rounded-[10px] border border-border-strong bg-surface text-text hover:opacity-90 contrast-border"
        >
          <HelpCircle className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
