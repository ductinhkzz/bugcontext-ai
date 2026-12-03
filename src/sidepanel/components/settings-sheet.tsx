import { useRef } from "react";
import { ExternalLink, Minus, Plus, X } from "lucide-react";
import type { ExtensionSettings, SessionHealth, ThemePreference } from "@/contracts";
import { useDialogFocusTrap } from "../hooks/use-dialog-focus-trap";
import { DiagnosticsDisclosure } from "./diagnostics-disclosure";

export interface SettingsSheetProps {
  readonly open: boolean;
  readonly settings: ExtensionSettings;
  readonly health: SessionHealth | undefined;
  readonly onUpdateSettings: (patch: Partial<ExtensionSettings>) => void;
  readonly onCopyDiagnostics: (payload: string) => void;
  readonly onClose: () => void;
}

const THEMES: readonly ThemePreference[] = ["dark", "light", "system"];

export function SettingsSheet({
  open,
  settings,
  health,
  onUpdateSettings,
  onCopyDiagnostics,
  onClose,
}: SettingsSheetProps) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useDialogFocusTrap({
    open,
    containerRef: dialogRef,
    initialFocusRef: closeBtnRef,
  });

  if (!open) return null;

  const openChromeShortcuts = (): void => {
    if (typeof chrome !== "undefined" && chrome.tabs?.create) {
      void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
    }
  };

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
        aria-labelledby="settings-sheet-title"
        data-testid="settings-sheet"
        className="flex max-h-[88vh] w-full flex-col rounded-t-[12px] border-t border-border-subtle bg-surface text-text"
      >
        <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-border-subtle px-4">
          <h2 id="settings-sheet-title" className="text-[15px] font-semibold">
            Settings
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] border border-border-subtle bg-surface-interactive text-text transition-colors hover:bg-surface-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-[13px]">
          {/* Theme */}
          <div className="space-y-1.5">
            <span id="theme-label" className="block text-[13px] font-semibold">
              Theme
            </span>
            <div role="group" aria-labelledby="theme-label" className="grid grid-cols-3 gap-2">
              {THEMES.map((theme) => {
                const active = settings.theme === theme;
                return (
                  <button
                    key={theme}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateSettings({ theme })}
                    className={`flex h-[48px] min-w-[48px] items-center justify-center rounded-[8px] border border-border-subtle text-[13px] font-semibold capitalize transition-colors ${
                      active
                        ? "bg-accent text-on-accent"
                        : "bg-surface-interactive text-text hover:bg-surface-hover"
                    }`}
                  >
                    {theme}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Steps to keep */}
          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2">
            <div>
              <p className="font-semibold">Steps to keep</p>
              <p id="desc-steps" className="text-[12px] text-text-muted">
                10 to 100 newest actions
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease steps to keep"
                aria-describedby="desc-steps"
                disabled={settings.stepLimit <= 10}
                onClick={() =>
                  onUpdateSettings({ stepLimit: Math.max(10, settings.stepLimit - 5) })
                }
                className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] border border-border-subtle bg-surface-interactive text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="tabular-nums w-9 text-center font-semibold">
                {settings.stepLimit}
              </span>
              <button
                type="button"
                aria-label="Increase steps to keep"
                aria-describedby="desc-steps"
                disabled={settings.stepLimit >= 100}
                onClick={() =>
                  onUpdateSettings({ stepLimit: Math.min(100, settings.stepLimit + 5) })
                }
                className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] border border-border-subtle bg-surface-interactive text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Token budget */}
          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2">
            <div>
              <p className="font-semibold">Token budget</p>
              <p id="desc-tokens" className="text-[12px] text-text-muted">
                500 to 8,000 tokens
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease token budget"
                aria-describedby="desc-tokens"
                disabled={settings.tokenBudget <= 500}
                onClick={() =>
                  onUpdateSettings({ tokenBudget: Math.max(500, settings.tokenBudget - 250) })
                }
                className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] border border-border-subtle bg-surface-interactive text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="tabular-nums w-12 text-center font-semibold">
                {settings.tokenBudget}
              </span>
              <button
                type="button"
                aria-label="Increase token budget"
                aria-describedby="desc-tokens"
                disabled={settings.tokenBudget >= 8000}
                onClick={() =>
                  onUpdateSettings({ tokenBudget: Math.min(8000, settings.tokenBudget + 250) })
                }
                className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] border border-border-subtle bg-surface-interactive text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Switches */}
          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2">
            <div>
              <p className="font-semibold">Mask emails</p>
              <p id="desc-emails" className="text-[12px] text-text-muted">
                Redacts email addresses as j***@d***.com
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.maskEmails}
              aria-label="Mask emails"
              aria-describedby="desc-emails"
              onClick={() => onUpdateSettings({ maskEmails: !settings.maskEmails })}
              className={`flex h-[48px] min-w-[64px] items-center justify-center rounded-[8px] border border-border-subtle px-3 font-semibold transition-colors ${
                settings.maskEmails
                  ? "bg-accent text-on-accent"
                  : "bg-surface-interactive text-text hover:bg-surface-hover"
              }`}
            >
              {settings.maskEmails ? "On" : "Off"}
            </button>
          </div>

          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2">
            <div>
              <p className="font-semibold">Include screenshot by default</p>
              <p id="desc-shot-default" className="text-[12px] text-text-muted">
                Bundle screenshot on Copy &amp; Export
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.includeScreenshotDefault}
              aria-label="Include screenshot by default"
              aria-describedby="desc-shot-default"
              onClick={() =>
                onUpdateSettings({
                  includeScreenshotDefault: !settings.includeScreenshotDefault,
                })
              }
              className={`flex h-[48px] min-w-[64px] items-center justify-center rounded-[8px] border border-border-subtle px-3 font-semibold transition-colors ${
                settings.includeScreenshotDefault
                  ? "bg-accent text-on-accent"
                  : "bg-surface-interactive text-text hover:bg-surface-hover"
              }`}
            >
              {settings.includeScreenshotDefault ? "On" : "Off"}
            </button>
          </div>

          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2">
            <div>
              <p className="font-semibold">Clear session after export</p>
              <p id="desc-clear-export" className="text-[12px] text-text-muted">
                Automatically reset after saving .zip
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.clearAfterExport}
              aria-label="Clear session after export"
              aria-describedby="desc-clear-export"
              onClick={() => onUpdateSettings({ clearAfterExport: !settings.clearAfterExport })}
              className={`flex h-[48px] min-w-[64px] items-center justify-center rounded-[8px] border border-border-subtle px-3 font-semibold transition-colors ${
                settings.clearAfterExport
                  ? "bg-accent text-on-accent"
                  : "bg-surface-interactive text-text hover:bg-surface-hover"
              }`}
            >
              {settings.clearAfterExport ? "On" : "Off"}
            </button>
          </div>

          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2">
            <div>
              <p className="font-semibold">Include framework context</p>
              <p id="desc-framework-context" className="text-[12px] text-text-muted">
                Detect React, Vue, or Next.js component &amp; key names locally
              </p>
            </div>
            <button
              type="button"
              role="switch"
              data-testid="switch-include-framework"
              aria-checked={settings.includeFrameworkContext}
              aria-label="Include framework context"
              aria-describedby="desc-framework-context"
              onClick={() =>
                onUpdateSettings({
                  includeFrameworkContext: !settings.includeFrameworkContext,
                })
              }
              className={`flex h-[48px] min-w-[64px] items-center justify-center rounded-[8px] border border-border-subtle px-3 font-semibold transition-colors ${
                settings.includeFrameworkContext
                  ? "bg-accent text-on-accent"
                  : "bg-surface-interactive text-text hover:bg-surface-hover"
              }`}
            >
              {settings.includeFrameworkContext ? "On" : "Off"}
            </button>
          </div>

          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2">
            <div>
              <p className="font-semibold">Include repro.spec.ts in .zip</p>
              <p id="desc-playwright-export" className="text-[12px] text-text-muted">
                Enable Playwright test copy &amp; include repro.spec.ts in .zip
              </p>
            </div>
            <button
              type="button"
              role="switch"
              data-testid="switch-enable-playwright"
              aria-checked={settings.enablePlaywrightExport}
              aria-label="Include repro.spec.ts in .zip"
              aria-describedby="desc-playwright-export"
              onClick={() =>
                onUpdateSettings({
                  enablePlaywrightExport: !settings.enablePlaywrightExport,
                })
              }
              className={`flex h-[48px] min-w-[64px] items-center justify-center rounded-[8px] border border-border-subtle px-3 font-semibold transition-colors ${
                settings.enablePlaywrightExport
                  ? "bg-accent text-on-accent"
                  : "bg-surface-interactive text-text hover:bg-surface-hover"
              }`}
            >
              {settings.enablePlaywrightExport ? "On" : "Off"}
            </button>
          </div>

          <div className="flex min-h-[56px] items-center justify-between gap-2 border-t border-border-subtle pt-2">
            <button
              type="button"
              onClick={openChromeShortcuts}
              className="flex h-[48px] w-full items-center justify-between rounded-[8px] border border-border-subtle bg-surface-interactive px-3 font-semibold text-text transition-colors hover:bg-surface-hover"
            >
              <span>Keyboard shortcuts</span>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <DiagnosticsDisclosure health={health} onCopyDiagnostics={onCopyDiagnostics} />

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
