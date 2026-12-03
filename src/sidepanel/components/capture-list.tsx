import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { CaptureSession, ConsoleIssue, NetworkFailure, ReproStep } from "@/contracts";
import type { PanelTabId } from "../state/panel-state";
import { ConsoleRow } from "./console-row";
import { IdleInstructionCard } from "./idle-instruction-card";
import { NetworkRow } from "./network-row";
import { StepRow } from "./step-row";
import { UnifiedEmptyState } from "./unified-empty-state";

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
  readonly isCapturing?: boolean;
  readonly canInteractWithPage?: boolean;
  readonly onQuickPick?: () => void;
  readonly onQuickScreenshot?: () => void;
  readonly onSelectItem: (item: SelectedDetailItem) => void;
}

const NOOP = (): void => {};

export function CaptureList({
  activeTab,
  session,
  restrictedReason,
  isArming,
  isPicking,
  isCapturing = false,
  canInteractWithPage = true,
  onQuickPick = NOOP,
  onQuickScreenshot = NOOP,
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
        <section className="m-3 rounded-[12px] border border-border-subtle bg-surface p-4 min-[360px]:m-4">
          <h2 className="text-[14px] font-semibold leading-5 text-text">
            Can&apos;t capture this page
          </h2>
          <p className="mt-1.5 text-[13px] leading-5 text-text-muted">
            Chrome blocks extensions on this page. Open your app in a normal tab.
          </p>
        </section>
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
            className="flex h-[56px] items-center gap-2 border-b border-border-subtle px-4"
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
            className="pointer-events-auto flex h-[44px] items-center rounded-full border border-border-subtle bg-accent px-4 text-[13px] font-semibold text-on-accent"
          >
            {unseenCount} new ↑
          </button>
        </div>
      ) : null}

      {isEmpty ? (
        <UnifiedEmptyState
          tab={activeTab}
          canInteractWithPage={canInteractWithPage}
          isPicking={isPicking}
          isCapturing={isCapturing}
          onQuickPick={onQuickPick}
          onQuickScreenshot={onQuickScreenshot}
        />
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
