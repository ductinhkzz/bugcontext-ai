export interface CounterTilesProps {
  readonly stepsCount: number;
  readonly networkCount: number;
  readonly consoleCount: number;
}

export function CounterTiles({ stepsCount, networkCount, consoleCount }: CounterTilesProps) {
  return (
    <section
      aria-label="Capture counters"
      className="counter-tiles-region grid shrink-0 grid-cols-3 gap-2 border-b border-border-strong bg-bg px-3 py-2 min-[360px]:px-4 contrast-border"
    >
      <div
        data-testid="counter-steps"
        className="flex flex-col items-center justify-center rounded-[10px] border border-border-strong bg-surface px-2 py-1 contrast-border"
      >
        <span className="tabular-nums text-[24px] font-semibold leading-[28px] text-text">
          {stepsCount}
        </span>
        <span className="text-[12px] leading-[16px] text-text-muted">Steps</span>
      </div>

      <div
        data-testid="counter-network"
        className="flex flex-col items-center justify-center rounded-[10px] border border-border-strong bg-surface px-2 py-1 contrast-border"
      >
        <span className="tabular-nums text-[24px] font-semibold leading-[28px] text-text">
          {networkCount}
        </span>
        <span className="text-[12px] leading-[16px] text-text-muted">Network</span>
      </div>

      <div
        data-testid="counter-console"
        className="flex flex-col items-center justify-center rounded-[10px] border border-border-strong bg-surface px-2 py-1 contrast-border"
      >
        <span className="tabular-nums text-[24px] font-semibold leading-[28px] text-text">
          {consoleCount}
        </span>
        <span className="text-[12px] leading-[16px] text-text-muted">Console</span>
      </div>
    </section>
  );
}
