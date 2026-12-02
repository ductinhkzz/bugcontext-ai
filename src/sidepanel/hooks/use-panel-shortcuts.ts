import { useEffect, useRef } from "react";

export interface PanelShortcutsOptions {
  readonly enabled: boolean;
  readonly onCopyPrompt: () => void;
  readonly onExportZip: () => void;
  readonly onTogglePick: () => void;
  readonly onToggleAnnotate?: (() => void) | undefined;
  readonly onOpenShortcuts: () => void;
  readonly onEscape: () => void;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
}

export function usePanelShortcuts(opts: PanelShortcutsOptions): void {
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  useEffect(() => {
    if (!opts.enabled) return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      const current = optsRef.current;
      const mod = isMacPlatform() ? event.metaKey : event.ctrlKey;

      if (event.key === "Escape") {
        current.onEscape();
        return;
      }

      if (mod && event.key === "Enter") {
        event.preventDefault();
        current.onCopyPrompt();
        return;
      }

      if (
        (mod && event.shiftKey && event.key.toLowerCase() === "e") ||
        (event.altKey && event.key.toLowerCase() === "e")
      ) {
        event.preventDefault();
        current.onExportZip();
        return;
      }

      if (event.altKey && event.key.toLowerCase() === "p") {
        event.preventDefault();
        current.onTogglePick();
        return;
      }

      if (event.altKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        current.onToggleAnnotate?.();
        return;
      }

      if (mod && event.key === "/") {
        event.preventDefault();
        current.onOpenShortcuts();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [opts.enabled]);
}
