export interface EmptyStateCardProps {
  readonly title: string;
  readonly body: string;
  readonly checklist?: readonly string[];
}

export function EmptyStateCard({ title, body, checklist }: EmptyStateCardProps) {
  return (
    <div className="m-3 rounded-[12px] border border-border-strong bg-surface p-4 min-[360px]:m-4 contrast-border">
      <h2 className="text-[14px] font-semibold leading-5 text-text">{title}</h2>
      <p className="mt-1.5 text-[13px] leading-5 text-text-muted">{body}</p>
      {checklist && checklist.length > 0 ? (
        <ul className="mt-3 space-y-1 text-[12px] leading-4 text-text-muted">
          {checklist.map((item) => (
            <li key={item}>• {item}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
