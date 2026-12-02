import { X } from "lucide-react";

export interface CoachCardProps {
  readonly onDismiss: () => void;
}

export function CoachCard({ onDismiss }: CoachCardProps) {
  return (
    <section
      aria-label="Quick start guide"
      className="mx-3 mt-3 rounded-[12px] border border-border-strong bg-surface p-3 min-[360px]:mx-4 contrast-border"
    >
      <div className="flex items-start justify-between gap-2">
        <ol className="space-y-1 text-[13px] leading-5 text-text">
          <li>
            <span className="font-semibold">1.</span> Reproduce the bug on the page
          </li>
          <li>
            <span className="font-semibold">2.</span> Pick an element or take a screenshot
            (optional)
          </li>
          <li>
            <span className="font-semibold">3.</span> Copy AI Prompt
          </li>
        </ol>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss quick start guide"
          className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-[10px] border border-border-strong bg-bg text-text hover:opacity-90 contrast-border"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
