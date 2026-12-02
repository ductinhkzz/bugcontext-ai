import type { Result } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";

const RESTRICTED_URL_RE =
  /^(chrome|chrome-extension|edge|about|view-source|devtools):|^https?:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i;

export interface ExecuteFilesInjection {
  readonly target: { readonly tabId: number };
  readonly world: "MAIN" | "ISOLATED";
  readonly injectImmediately: boolean;
  readonly files: string[];
}

export interface ExecuteFuncInjection<TArgs extends unknown[]> {
  readonly target: { readonly tabId: number };
  readonly world: "MAIN" | "ISOLATED";
  readonly injectImmediately: boolean;
  readonly func: (...args: TArgs) => void;
  readonly args: TArgs;
}

export interface ScriptingApiLike {
  executeScript: (
    injection: ExecuteFilesInjection | ExecuteFuncInjection<[string, string, boolean]>,
  ) => Promise<unknown>;
}

export interface InjectCaptureParams {
  readonly tabId: number;
  readonly sessionId: string;
  readonly channelToken: string;
  readonly maskEmails: boolean;
  readonly url?: string | undefined;
  readonly scripting?: ScriptingApiLike | undefined;
}

export function isRestrictedUrl(rawUrl?: string): boolean {
  if (rawUrl === undefined) {
    return false;
  }
  if (!rawUrl.trim()) {
    return true;
  }
  return RESTRICTED_URL_RE.test(rawUrl.trim());
}

function classifyInjectionError(error: unknown): "RESTRICTED_PAGE" | "INJECTION_FAILED" {
  const msg = unknownToErrorMessage(error).toLowerCase();
  if (
    msg.includes("cannot access contents of url") ||
    msg.includes("cannot access a chrome://") ||
    msg.includes("chrome-extension://") ||
    msg.includes("file url") ||
    msg.includes("extensions gallery cannot be scripted") ||
    msg.includes("restricted")
  ) {
    return "RESTRICTED_PAGE";
  }
  return "INJECTION_FAILED";
}

function armMainInWorld(sessionId: string, channelToken: string, maskEmails: boolean): void {
  const fn = (globalThis as Record<symbol, unknown>)[Symbol.for("bugcontext.armMain")];
  if (typeof fn === "function") {
    (fn as (sid: string, tok: string, mask: boolean) => void)(sessionId, channelToken, maskEmails);
  }
}

function armIsolatedInWorld(sessionId: string, channelToken: string, maskEmails: boolean): void {
  const fn = (globalThis as Record<symbol, unknown>)[Symbol.for("bugcontext.armIsolated")];
  if (typeof fn === "function") {
    (fn as (sid: string, tok: string, mask: boolean) => void)(sessionId, channelToken, maskEmails);
  }
}

export async function injectCaptureScripts(
  params: InjectCaptureParams,
): Promise<Result<void, BugContextError>> {
  if (params.url !== undefined && isRestrictedUrl(params.url)) {
    return err(
      new BugContextError({
        code: "RESTRICTED_PAGE",
        context: "background",
        message: "Chrome blocks extensions on this page.",
      }),
    );
  }

  const scripting = params.scripting ?? (chrome.scripting as unknown as ScriptingApiLike);

  try {
    // MV3 2-step injection: files first, then func + args (Chrome disallows files + args in one call)
    await scripting.executeScript({
      target: { tabId: params.tabId },
      world: "MAIN",
      injectImmediately: true,
      files: ["capture-main.js"],
    });
    await scripting.executeScript({
      target: { tabId: params.tabId },
      world: "MAIN",
      injectImmediately: true,
      func: armMainInWorld,
      args: [params.sessionId, params.channelToken, params.maskEmails],
    });

    await scripting.executeScript({
      target: { tabId: params.tabId },
      world: "ISOLATED",
      injectImmediately: true,
      files: ["capture-isolated.js"],
    });
    await scripting.executeScript({
      target: { tabId: params.tabId },
      world: "ISOLATED",
      injectImmediately: true,
      func: armIsolatedInWorld,
      args: [params.sessionId, params.channelToken, params.maskEmails],
    });

    return ok(undefined);
  } catch (error) {
    const code = classifyInjectionError(error);
    return err(
      new BugContextError({
        code,
        context: "background",
        message:
          code === "RESTRICTED_PAGE"
            ? "Chrome blocks extensions on this page."
            : `Script injection failed: ${unknownToErrorMessage(error)}`,
        causeDetail: unknownToErrorMessage(error),
      }),
    );
  }
}
