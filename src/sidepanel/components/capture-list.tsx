import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { CaptureSession, ConsoleIssue, NetworkFailure, ReproStep } from "@/contracts";
import type { PanelTabId } from "../state/panel-state";
import { CoachCard } from "./coach-card";
import { ConsoleRow } from "./console-row";
import { EmptyStateCard } from "./empty-state-card";
import { IdleInstructionCard } from "./idle-instruction-card";
import { NetworkRow } from "./network-row";
import { StepRow } from "./step-row";

export type SelectedDetailItem =
  | { readonly kind: "step"; readonly item: ReproStep }
  | { readonly kind: "network"; readonly item: NetworkFailure }
  | { readonly kind: "console"; readonly item: ConsoleIssue };

export interface CaptureListProps {
  readonly activeTab: Exclude<PanelTabId, "preview">;
  readonly session: CaptureSession | null;
  readonly restrictedReason: boolean;
  readonly isArming: boolean;
  readonly isPicking: boolean;
  readonly showCoachCard: boolean;
  readonly onDismissCoach: () => void;
  readonly onSelectItem: (item: SelectedDetailItem) => void;
}

export function CaptureList({
  activeTab,
  session,
  restrictedReason,
  isArming,
  isPicking,
  showCoachCard,
  onDismissCoach,
  onSelectItem,
}: CaptureListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [unseenCount, setUnseenCount] = useState(0);
  const prevLengthRef = useRef(0);
  const prevTabRef = useRef(activeTab);

  const stepsNewest = session ? [...session.steps].reverse() : [];
  const networkNewest = session ? [...session.networkFailures].reverse() : [];
  const consoleSorted = session
    ? [...session.consoleIssues].sort((a, b) => b.lastAt - a.lastAt)
    : [];

  const currentCount =
    activeTab === "steps"
      ? stepsNewest.length
      : activeTab === "network"
        ? networkNewest.length
        : consoleSorted.length;

  useEffect(() => {
    if (prevTabRef.current !== activeTab) {
      prevTabRef.current = activeTab;
      prevLengthRef.current = currentCount;
      setUnseenCount(0);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    if (currentCount > prevLengthRef.current && el.scrollTop > 24) {
      setUnseenCount((c) => c + (currentCount - prevLengthRef.current));
    } else if (el.scrollTop <= 24) {
      setUnseenCount(0);
    }
    prevLengthRef.current = currentCount;
  }, [activeTab, currentCount]);

  const handleScroll = (): void => {
    const el = containerRef.current;
    if (el && el.scrollTop <= 12 && unseenCount > 0) {
      setUnseenCount(0);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    const container = containerRef.current;
    if (!container) return;
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button[data-testid^='row-']"),
    );
    if (buttons.length === 0) return;

    const currentIdx = buttons.findIndex((btn) => btn === document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = currentIdx < buttons.length - 1 ? currentIdx + 1 : 0;
      buttons[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = currentIdx > 0 ? currentIdx - 1 : buttons.length - 1;
      buttons[prev]?.focus();
    }
  };

  if (restrictedReason) {
    return (
      <div
        id={`tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
        data-testid="capture-list"
        className="flex-1 min-h-[120px] overflow-y-auto"
      >
        <EmptyStateCard
          title="Can't capture this page"
          body="Chrome blocks extensions on this page. Open your app in a normal tab and click the toolbar icon."
        />
      </div>
    );
  }

  if (isArming) {
    return (
      <div
        id={`tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
        data-testid="capture-list"
        className="flex-1 min-h-[120px] overflow-y-auto"
      >
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="flex h-[56px] items-center gap-2 border-b border-border-strong px-4 contrast-border"
            aria-hidden="true"
          >
            <div className="h-3 w-8 rounded bg-surface" />
            <div className="h-4 flex-1 rounded bg-surface" />
          </div>
        ))}
      </div>
    );
  }

  if (!session) {
    return (
      <div
        id={`tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
        data-testid="capture-list"
        className="flex-1 min-h-[120px] overflow-y-auto"
      >
        <IdleInstructionCard />
      </div>
    );
  }

  const isEmpty = currentCount === 0;

  return (
    <div
      ref={containerRef}
      id={`tabpanel-${activeTab}`}
      role="tabpanel"
      aria-labelledby={`tab-${activeTab}`}
      data-testid="capture-list"
      onScroll={handleScroll}
      onKeyDown={handleKeyDown}
      className={`relative flex-1 min-h-[120px] overflow-y-auto [overflow-anchor:auto] ${
        isPicking ? "opacity-60" : ""
      }`}
    >
      {unseenCount > 0 ? (
        <div className="pointer-events-none sticky top-2 z-10 flex h-0 justify-center overflow-visible">
          <button
            type="button"
            onClick={() => {
              containerRef.current?.scrollTo({ top: 0, behavior: "auto" });
              setUnseenCount(0);
            }}
            className="pointer-events-auto flex h-[48px] items-center rounded-full border border-border-strong bg-accent px-4 text-[13px] font-semibold text-on-accent"
          >
            {unseenCount} new ↑
          </button>
        </div>
      ) : null}

      {isEmpty ? (
        <>
          {activeTab === "steps" && showCoachCard ? <CoachCard onDismiss={onDismissCoach} /> : null}
          {activeTab === "steps" ? (
            <EmptyStateCard
              title="Ready to capture"
              body="Reproduce the bug on the page. We'll collect clicks, failed requests and console errors."
              checklist={[
                "Semantic DOM repro steps (passwords never read)",
                "Redacted 4xx/5xx fetch & XHR failures",
                "Deduplicated console errors and stack frames",
              ]}
            />
          ) : activeTab === "network" ? (
            <EmptyStateCard
              title="No failed requests yet"
              body="No failed requests yet. Only 4xx/5xx and network errors are captured."
            />
          ) : (
            <EmptyStateCard
              title="No console errors yet"
              body="No console errors yet. Duplicates are merged into one row with a count."
            />
          )}
        </>
      ) : activeTab === "steps" ? (
        stepsNewest.map((step) => (
          <StepRow
            key={step.seq}
            step={step}
            onSelect={(s) => onSelectItem({ kind: "step", item: s })}
          />
        ))
      ) : activeTab === "network" ? (
        networkNewest.map((failure, index) => (
          <NetworkRow
            key={failure.id}
            failure={failure}
            index={index}
            onSelect={(f) => onSelectItem({ kind: "network", item: f })}
          />
        ))
      ) : (
        consoleSorted.map((issue, index) => (
          <ConsoleRow
            key={issue.fingerprint}
            issue={issue}
            index={index}
            onSelect={(c) => onSelectItem({ kind: "console", item: c })}
          />
        ))
      )}
    </div>
  );
}
