import { useRef, type KeyboardEvent } from "react";
import type { PanelTabId } from "../state/panel-state";

export interface TabBarProps {
  readonly activeTab: PanelTabId;
  readonly onSelectTab: (tab: PanelTabId) => void;
  readonly stepsCount: number;
  readonly networkCount: number;
  readonly consoleCount: number;
  readonly hasScreenshot: boolean;
}

const TAB_ORDER: readonly PanelTabId[] = ["steps", "network", "console", "preview"];

export function TabBar({
  activeTab,
  onSelectTab,
  stepsCount,
  networkCount,
  consoleCount,
  hasScreenshot,
}: TabBarProps) {
  const tabRefs = useRef<Record<PanelTabId, HTMLButtonElement | null>>({
    steps: null,
    network: null,
    console: null,
    preview: null,
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const idx = TAB_ORDER.indexOf(activeTab);
    if (idx === -1) return;

    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") {
      nextIdx = (idx + 1) % TAB_ORDER.length;
    } else if (event.key === "ArrowLeft") {
      nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = TAB_ORDER.length - 1;
    }

    if (nextIdx !== null) {
      event.preventDefault();
      const targetTab = TAB_ORDER[nextIdx];
      if (targetTab) {
        onSelectTab(targetTab);
        tabRefs.current[targetTab]?.focus();
      }
    }
  };

  const tabs: ReadonlyArray<{
    readonly id: PanelTabId;
    readonly label: string;
    readonly count?: number;
    readonly ariaLabel: string;
  }> = [
    {
      id: "steps",
      label: "Steps",
      count: stepsCount,
      ariaLabel: `Steps, ${stepsCount} captured`,
    },
    {
      id: "network",
      label: "Network",
      count: networkCount,
      ariaLabel: `Network, ${networkCount} failures`,
    },
    {
      id: "console",
      label: "Console",
      count: consoleCount,
      ariaLabel: `Console, ${consoleCount} issues`,
    },
    {
      id: "preview",
      label: "Preview",
      ariaLabel: hasScreenshot ? "Preview, screenshot ready" : "Preview",
    },
  ];

  return (
    <div
      role="tablist"
      aria-label="Bug context sections"
      onKeyDown={handleKeyDown}
      className="grid h-[40px] shrink-0 grid-cols-4 items-center gap-1 border-b border-border-subtle bg-surface px-1.5 min-[360px]:px-2"
    >
      {tabs.map((tab) => {
        const selected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            data-testid={`tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`tabpanel-${tab.id}`}
            aria-label={tab.ariaLabel}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelectTab(tab.id)}
            className={`flex h-[36px] min-w-0 items-center justify-center gap-1 rounded-[6px] px-1 min-[360px]:px-2 text-[12px] font-semibold transition-colors ${
              selected
                ? "bg-surface-interactive text-text"
                : "text-text-muted hover:bg-surface-hover hover:text-text"
            }`}
          >
            <span className="truncate">{tab.label}</span>
            {tab.count !== undefined ? (
              <span
                data-testid={`counter-${tab.id}`}
                aria-hidden={tab.count === 0}
                className={`tabular-nums min-w-[20px] shrink-0 rounded-full bg-surface-hover px-1.5 py-0.5 text-center text-[11px] font-semibold leading-none text-text ${
                  tab.count > 0 ? "" : "invisible"
                }`}
              >
                {tab.count > 0 ? tab.count : "0"}
              </span>
            ) : null}
            {tab.id === "preview" ? (
              <span
                aria-hidden="true"
                className={`inline-block h-2 w-2 shrink-0 rounded-full bg-success ${
                  hasScreenshot ? "" : "invisible"
                }`}
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
