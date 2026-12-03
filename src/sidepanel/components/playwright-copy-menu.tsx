import { Check, ChevronDown, Code2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface PlaywrightCopyMenuProps {
  readonly enablePlaywrightExport: boolean;
  readonly hasSteps: boolean;
  readonly onTogglePlaywrightExport: () => void;
  readonly onCopyPlaywright: () => void;
}

export function PlaywrightCopyMenu({
  enablePlaywrightExport,
  hasSteps,
  onTogglePlaywrightExport,
  onCopyPlaywright,
}: PlaywrightCopyMenuProps) {
  const [open, setOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const canCopy = enablePlaywrightExport && hasSteps;
  const disabledReason = !enablePlaywrightExport
    ? "Enable Playwright export above to copy."
    : !hasSteps
      ? "Record at least 1 step to copy."
      : "";

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent): void => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [open]);

  const handleToggleMenu = (): void => {
    setOpen((prev) => {
      const next = !prev;
      if (next && disabledReason) {
        setAnnouncement(disabledReason);
      }
      return next;
    });
  };

  const handleCopyClick = (): void => {
    if (!canCopy) {
      setAnnouncement(disabledReason);
      return;
    }
    onCopyPlaywright();
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-testid="btn-playwright-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Playwright export options"
        onClick={handleToggleMenu}
        className={`flex h-[44px] min-w-[36px] items-center justify-center rounded-[10px] px-2 text-text hairline-border contrast-border transition-colors ${
          open ? "bg-surface-hover" : "bg-surface-interactive hover:bg-surface-hover"
        }`}
      >
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Playwright export options"
          className="absolute bottom-full right-0 z-40 mb-2 flex w-[264px] max-w-[calc(100vw-20px)] flex-col gap-1 rounded-[12px] bg-surface p-1.5 shadow-lg hairline-border contrast-border"
        >
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={enablePlaywrightExport}
            data-testid="menu-toggle-playwright"
            onClick={onTogglePlaywrightExport}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-[12px] font-medium text-text hover:bg-surface-hover"
          >
            <span>Enable Playwright .spec.ts</span>
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] hairline-border ${
                enablePlaywrightExport
                  ? "bg-accent text-on-accent"
                  : "bg-surface-interactive text-text-muted"
              }`}
              aria-hidden="true"
            >
              {enablePlaywrightExport ? <Check className="h-3.5 w-3.5" /> : null}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="menu-copy-playwright"
            aria-disabled={!canCopy}
            onClick={handleCopyClick}
            className={`flex min-h-[44px] w-full flex-col items-start justify-center gap-0.5 rounded-[8px] px-2.5 py-2 text-left transition-colors ${
              canCopy
                ? "text-text hover:bg-surface-hover"
                : "cursor-not-allowed text-text-muted opacity-70"
            }`}
          >
            <span className="flex items-center gap-1.5 text-[12px] font-semibold">
              <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Copy Playwright .spec.ts</span>
            </span>
            {!canCopy ? (
              <span className="text-[11px] font-normal text-text-muted">{disabledReason}</span>
            ) : null}
          </button>
        </div>
      ) : null}

      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
