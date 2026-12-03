import type { FrameworkContext } from "@/contracts";
import { sanitizeFrameworkContext } from "@/domain/framework-sanitize";

export interface FrameworkBadgeSummary {
  readonly headline: string;
  readonly nextLabel: string | null;
  readonly chainText: string | null;
  readonly keysText: string | null;
  readonly rootSelector: string | null;
}

function capitalizeFramework(kind: FrameworkContext["framework"]): string {
  if (kind === "react") return "React";
  if (kind === "vue") return "Vue";
  return "unknown";
}

export function formatFrameworkBadgeSummary(raw: FrameworkContext): FrameworkBadgeSummary {
  const ctx = sanitizeFrameworkContext(raw, { maskEmails: true });
  const headline =
    ctx.framework === "unknown"
      ? "Framework: unknown"
      : `${capitalizeFramework(ctx.framework)}${ctx.frameworkVersion ? ` ${ctx.frameworkVersion}` : ""}`;

  const nextLabel = ctx.nextjs
    ? `Next.js ${ctx.nextjs.router}${ctx.nextjs.route ? ` · ${ctx.nextjs.route}` : ""}${ctx.nextjs.version ? ` (v${ctx.nextjs.version})` : ""}`
    : null;

  const chainText = ctx.componentChain.length > 0 ? ctx.componentChain.join(" > ") : null;
  const keysText = ctx.stateKeys.length > 0 ? ctx.stateKeys.join(", ") : null;
  const rootSelector = ctx.rootSelector ?? null;

  return {
    headline,
    nextLabel,
    chainText,
    keysText,
    rootSelector,
  };
}

export interface FrameworkBadgeProps {
  readonly framework: FrameworkContext | null;
}

export function FrameworkBadge({ framework }: FrameworkBadgeProps) {
  if (!framework) return null;
  const summary = formatFrameworkBadgeSummary(framework);

  return (
    <section
      data-testid="framework-badge"
      aria-label="Framework context"
      className="mt-2 max-h-[120px] overflow-y-auto rounded-[12px] border border-border-subtle bg-surface px-3 py-2 text-[12px] leading-4 text-text"
    >
      <div className="flex flex-wrap items-center gap-1.5 font-semibold">
        <span className="rounded-[6px] border border-border-subtle bg-surface-interactive px-1.5 py-0.5 font-mono text-[11px] text-accent">
          {summary.headline}
        </span>
        {summary.nextLabel ? (
          <span className="rounded-[6px] border border-border-subtle bg-surface-interactive px-1.5 py-0.5 font-mono text-[11px] text-text">
            {summary.nextLabel}
          </span>
        ) : null}
        {summary.rootSelector ? (
          <span className="font-mono text-[11px] text-text-muted">
            Root: {summary.rootSelector}
          </span>
        ) : null}
      </div>

      {summary.chainText ? (
        <p className="mt-1 break-words font-mono text-[11px] text-text">
          <span className="font-sans font-semibold text-text-muted">Chain: </span>
          {summary.chainText}
        </p>
      ) : null}

      {summary.keysText ? (
        <p className="mt-0.5 break-words font-mono text-[11px] text-text-muted">
          <span className="font-sans font-semibold">State keys: </span>
          {summary.keysText}
        </p>
      ) : null}
    </section>
  );
}
