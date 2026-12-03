export function IdleInstructionCard() {
  return (
    <section
      data-testid="idle-instructions"
      aria-label="How to start recording"
      className="m-3 rounded-[12px] border border-border-subtle bg-surface p-4 text-text min-[360px]:m-4"
    >
      <h2 className="text-[14px] font-semibold leading-5 text-text">
        To start recording this tab:
      </h2>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-text">
        <kbd className="rounded-[6px] border border-border-subtle bg-surface-interactive px-2 py-1 font-mono text-[12px] font-semibold text-text">
          Alt
        </kbd>
        <span aria-hidden="true">+</span>
        <kbd className="rounded-[6px] border border-border-subtle bg-surface-interactive px-2 py-1 font-mono text-[12px] font-semibold text-text">
          Shift
        </kbd>
        <span aria-hidden="true">+</span>
        <kbd className="rounded-[6px] border border-border-subtle bg-surface-interactive px-2 py-1 font-mono text-[12px] font-semibold text-text">
          B
        </kbd>
      </div>

      <p className="mt-2.5 text-[14px] leading-5 text-text">
        or click the <span className="font-semibold">BugContext AI</span> toolbar icon.
      </p>

      <p className="mt-3 text-[12px] leading-4 text-text-muted">
        Chrome only lets extensions record after you do this — so we never need permission to read
        all sites.
      </p>
    </section>
  );
}
