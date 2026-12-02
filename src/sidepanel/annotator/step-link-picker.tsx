import type { BadgeOp, ReproStep } from "@/contracts";

export interface StepLinkPickerProps {
  readonly selectedBadge: BadgeOp | null;
  readonly steps: readonly ReproStep[];
  readonly onLinkStep: (badgeId: string, stepSeq?: number) => void;
}

export function StepLinkPicker({ selectedBadge, steps, onLinkStep }: StepLinkPickerProps) {
  const selectValue =
    selectedBadge?.linkedStepSeq !== undefined ? String(selectedBadge.linkedStepSeq) : "";

  return (
    <div
      data-testid="step-link-picker"
      className="mt-2 flex h-[48px] shrink-0 items-center justify-between gap-2"
    >
      <label
        htmlFor="annotator-step-link"
        className="shrink-0 text-[12px] font-semibold text-text-muted"
      >
        {selectedBadge ? `Badge #${selectedBadge.number} step` : "Link to step"}
      </label>

      <select
        id="annotator-step-link"
        data-testid="select-badge-step"
        disabled={!selectedBadge}
        value={selectValue}
        onChange={(event) => {
          if (!selectedBadge) return;
          const raw = event.target.value;
          const parsed = raw ? Number(raw) : undefined;
          onLinkStep(
            selectedBadge.id,
            parsed !== undefined && Number.isInteger(parsed) && parsed > 0 ? parsed : undefined,
          );
        }}
        className="h-[48px] min-w-0 flex-1 rounded-[10px] border border-border-strong bg-surface px-2.5 text-[12px] font-medium text-text disabled:opacity-50 contrast-border"
      >
        <option value="">{selectedBadge ? "Unlinked" : "Place or tap a badge to link"}</option>
        {steps.map((step) => (
          <option key={step.seq} value={String(step.seq)}>
            #{step.seq} [{step.kind}] {step.target.primary}
          </option>
        ))}
      </select>
    </div>
  );
}
