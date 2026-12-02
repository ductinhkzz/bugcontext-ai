import { ExternalLink, ShieldCheck } from "lucide-react";

export interface TrustBarProps {
  readonly redactionTotal: number;
}

export function TrustBar({ redactionTotal }: TrustBarProps) {
  return (
    <div
      data-testid="trust-bar"
      className="flex h-[48px] shrink-0 items-center justify-between border-t border-border-strong bg-surface px-3 min-[360px]:px-4 contrast-border"
    >
      <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-text">
        <ShieldCheck className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        <span className="truncate">
          Local only ·{" "}
          <span data-testid="redaction-count" className="tabular-nums font-semibold">
            {redactionTotal}
          </span>{" "}
          secrets redacted
        </span>
      </div>

      <a
        href="https://bugcontext.dev/privacy"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Privacy policy (opens in new tab)"
        className="flex h-[48px] min-w-[48px] shrink-0 items-center justify-end gap-1 pl-2 text-[12px] font-semibold text-accent underline-offset-2 hover:underline"
      >
        <span>Privacy</span>
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </a>
    </div>
  );
}
