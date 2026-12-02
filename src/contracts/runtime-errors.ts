import type { CaptureErrorCode } from "./common";
import type { DiagnosticsEntry } from "./errors";

export class BugContextError extends Error {
  public readonly code: CaptureErrorCode;
  public readonly context: DiagnosticsEntry["context"];
  public readonly recoverable: boolean;
  public readonly causeDetail: string | undefined;

  constructor(params: {
    code: CaptureErrorCode;
    context: DiagnosticsEntry["context"];
    message: string;
    recoverable?: boolean | undefined;
    causeDetail?: string | undefined;
  }) {
    super(params.message);
    this.name = "BugContextError";
    this.code = params.code;
    this.context = params.context;
    this.recoverable = params.recoverable ?? true;
    this.causeDetail = params.causeDetail;
  }

  public toDiagnosticsEntry(nowMs: number): DiagnosticsEntry {
    return {
      at: nowMs,
      code: this.code,
      context: this.context,
      message: this.message.slice(0, 400),
      recoverable: this.recoverable,
    };
  }
}

export type Result<T, E = BugContextError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
