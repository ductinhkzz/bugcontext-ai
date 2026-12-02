import type { ReactNode } from "react";

const REDACTED_TOKEN_RE = /(\[REDACTED:([a-z0-9_]+)\])/g;

export interface CensorChipProps {
  readonly label: string;
}

export function CensorChip({ label }: CensorChipProps) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-redact-fill px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none text-redact-text censor-bar-animate"
      title={`Redacted: ${label}`}
    >
      <span aria-hidden="true">▇▇▇</span>
      <span>{label}</span>
    </span>
  );
}

export function renderRedactedText(text: string): ReactNode {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(REDACTED_TOKEN_RE.source, "g");

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const cls = match[2] ?? "secret";
    parts.push(<CensorChip key={`${match.index}-${cls}`} label={cls} />);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex === 0) {
    return text;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return <>{parts}</>;
}
