import { X } from "lucide-react";

export interface ToastNotice {
  readonly id: number;
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export interface ToastProps {
  readonly toast: ToastNotice | null;
  readonly onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  return (
    <div
      data-testid="toast"
      role="status"
      className="fixed bottom-[176px] left-3 right-3 z-30 flex min-h-[48px] items-center justify-between gap-2 rounded-[10px] border border-border-strong bg-redact-fill px-3 py-2 text-[13px] font-medium text-redact-text contrast-border"
    >
      <span className="min-w-0 flex-1">{toast.message}</span>

      <div className="flex shrink-0 items-center gap-2">
        {toast.actionLabel && toast.onAction ? (
          <button
            type="button"
            onClick={toast.onAction}
            className="flex h-[48px] min-w-[48px] items-center justify-center rounded-[8px] border border-border-strong bg-accent px-3 text-[12px] font-semibold text-on-accent"
          >
            {toast.actionLabel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] text-redact-text hover:opacity-80"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
