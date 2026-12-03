import type { ReproStep } from "@/contracts";

export interface StepRowProps {
  readonly step: ReproStep;
  readonly onSelect: (step: ReproStep) => void;
}

export function StepRow({ step, onSelect }: StepRowProps) {
  return (
    <button
      type="button"
      data-testid={`row-step-${step.seq}`}
      onClick={() => onSelect(step)}
      className="flex h-[56px] w-full shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-bg px-3 text-left transition-colors hover:bg-surface min-[360px]:px-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="tabular-nums shrink-0 text-[12px] font-semibold text-text-muted">
          #{step.seq}
        </span>
        <span className="shrink-0 rounded-full border border-border-subtle bg-surface-interactive px-2 py-0.5 text-[11px] font-semibold text-text">
          {step.kind}
        </span>
        <span className="truncate font-mono text-[13px] font-semibold text-text">
          {step.target.primary}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {step.repeatCount > 1 ? (
          <span className="tabular-nums rounded-full border border-border-subtle bg-surface-interactive px-2 py-0.5 text-[12px] font-semibold text-text">
            ×{step.repeatCount}
          </span>
        ) : null}
      </div>
    </button>
  );
}
