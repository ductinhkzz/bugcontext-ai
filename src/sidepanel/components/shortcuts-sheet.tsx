import { useRef } from "react";
import { ExternalLink, X } from "lucide-react";
import { useDialogFocusTrap } from "../hooks/use-dialog-focus-trap";
import { isMacPlatform } from "../hooks/use-panel-shortcuts";

export interface ShortcutsSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function ShortcutsSheet({ open, onClose }: ShortcutsSheetProps) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useDialogFocusTrap({
    open,
    containerRef: dialogRef,
    initialFocusRef: closeBtnRef,
  });

  if (!open) return null;

  const mod = isMacPlatform() ? "⌘" : "Ctrl";

  const shortcuts: ReadonlyArray<{ readonly keys: string; readonly label: string }> = [
    { keys: "Alt+Shift+B", label: "Arm capture & open Side Panel (browser-wide)" },
    { keys: "Alt+Shift+S", label: "Capture annotated screenshot (browser-wide)" },
    { keys: `${mod}+Enter`, label: "Copy AI Prompt" },
    { keys: `${mod}+Shift+E / Alt+E`, label: "Export .zip bundle" },
    { keys: "Alt+P", label: "Toggle element picker" },
    { keys: "Alt+A", label: "Toggle screenshot annotator" },
    { keys: `${mod}+Z / ${mod}+Shift+Z`, label: "Undo / redo screenshot annotation" },
    { keys: `${mod}+/`, label: "Open keyboard shortcuts" },
    { keys: "Esc", label: "Cancel pick, close sheet or toast" },
    { keys: "↑ / ↓ / Enter", label: "Navigate rows and open details" },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-end bg-black/55"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-sheet-title"
        className="flex max-h-[82vh] w-full flex-col rounded-t-[12px] border-t border-border-subtle bg-surface text-text"
      >
        <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-border-subtle px-4">
          <h2 id="shortcuts-sheet-title" className="text-[15px] font-semibold">
            Keyboard shortcuts
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] border border-border-subtle bg-surface-interactive text-text transition-colors hover:bg-surface-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-[13px]">
          <ul className="space-y-2">
            {shortcuts.map((item) => (
              <li
                key={item.keys}
                className="flex items-center justify-between gap-3 rounded-[10px] border border-border-subtle bg-bg px-3 py-2.5"
              >
                <span className="text-text">{item.label}</span>
                <kbd className="shrink-0 rounded-[6px] border border-border-subtle bg-surface-interactive px-2 py-1 font-mono text-[12px] font-semibold text-text">
                  {item.keys}
                </kbd>
              </li>
            ))}
          </ul>

          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2 text-[12px] text-text-muted">
            <a
              href="https://bugcontext.dev/about"
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-[48px] min-w-[48px] items-center gap-1 font-semibold text-accent hover:underline"
            >
              <span>About BugContext AI</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <a
              href="https://bugcontext.dev/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-[48px] min-w-[48px] items-center justify-end gap-1 font-semibold text-accent hover:underline"
            >
              <span>Privacy</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
