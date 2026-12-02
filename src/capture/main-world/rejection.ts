import { safeSerializeArg } from "./safe-serialize";

export interface CoercedRejection {
  readonly name: string;
  readonly message: string;
  readonly nonError: boolean;
  readonly stack?: string | undefined;
}

const DEFAULT_NON_ERROR_NAME = "NonErrorRejection";
const DEFAULT_REJECTION_MSG = "Unhandled promise rejection";

/**
 * Coerces an arbitrary `unhandledrejection` reason into a bounded error shape
 * with a `nonError` flag so non-Error rejections remain distinguishable.
 */
export function coerceRejection(reason: unknown): CoercedRejection {
  if (reason instanceof Error) {
    const name = (reason.name || "Error").trim().slice(0, 64) || "Error";
    const message = (reason.message || name || DEFAULT_REJECTION_MSG).slice(0, 2000);
    return {
      name,
      message,
      nonError: false,
      ...(typeof reason.stack === "string" ? { stack: reason.stack } : {}),
    };
  }

  let name = DEFAULT_NON_ERROR_NAME;
  let stack: string | undefined;

  if (typeof reason === "object" && reason !== null) {
    const rec = reason as Record<string, unknown>;
    if (typeof rec["name"] === "string" && rec["name"].trim()) {
      name = rec["name"].trim().slice(0, 64);
    }
    if (typeof rec["stack"] === "string") {
      stack = rec["stack"];
    }
  }

  const serialized = safeSerializeArg(reason).trim();
  const message = (serialized || DEFAULT_REJECTION_MSG).slice(0, 2000);

  return {
    name,
    message,
    nonError: true,
    ...(stack !== undefined ? { stack } : {}),
  };
}
