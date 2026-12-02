import type { BoundingRect, Result } from "@/contracts";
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

export interface ExecuteFuncInjection<TArgs extends unknown[] = unknown[], TReturn = void> {
  readonly target: { readonly tabId: number };
  readonly world: "MAIN" | "ISOLATED";
  readonly injectImmediately: boolean;
  readonly func: (...args: TArgs) => TReturn;
  readonly args: TArgs;
}

export interface ScriptingApiLike {
  executeScript: (
    injection: ExecuteFilesInjection | ExecuteFuncInjection<[string, string, boolean]>,
  ) => Promise<unknown>;
}

export interface ProbeScriptingApiLike {
  executeScript: (
    injection:
      | ExecuteFilesInjection
      | ExecuteFuncInjection<[string, string[], BoundingRect | null], unknown>,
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

export interface InjectProbeParams {
  readonly tabId: number;
  readonly sessionId: string;
  readonly selectors: readonly string[];
  readonly rect?: BoundingRect | undefined;
  readonly url?: string | undefined;
  readonly scripting?: ProbeScriptingApiLike | undefined;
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

const RESTRICTED_ERR_RE =
  /cannot access|chrome-extension:\/\/|file url|extensions gallery|restricted/;

function classifyInjectionError(error: unknown): "RESTRICTED_PAGE" | "INJECTION_FAILED" {
  return RESTRICTED_ERR_RE.test(unknownToErrorMessage(error).toLowerCase())
    ? "RESTRICTED_PAGE"
    : "INJECTION_FAILED";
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

function runFrameworkProbeInWorld(
  sessionId: string,
  selectors: string[],
  rect: BoundingRect | null,
): unknown {
  const fn = (globalThis as Record<symbol, unknown>)[Symbol.for("bugcontext.runFrameworkProbe")];
  if (typeof fn !== "function") {
    return null;
  }
  return (fn as (sid: string, sels: readonly string[], r?: BoundingRect) => unknown)(
    sessionId,
    selectors,
    rect ?? undefined,
  );
}

function restrictedErr(): Result<never, BugContextError> {
  return err(
    new BugContextError({
      code: "RESTRICTED_PAGE",
      context: "background",
      message: "Restricted page.",
    }),
  );
}

async function runTwoStepStep<TArgs extends unknown[], TReturn>(
  scripting:
    | {
        executeScript: (
          injection: ExecuteFilesInjection | ExecuteFuncInjection<TArgs, TReturn>,
        ) => Promise<unknown>;
      }
    | undefined,
  tabId: number,
  world: "MAIN" | "ISOLATED",
  file: string,
  func: (...args: TArgs) => TReturn,
  args: TArgs,
): Promise<unknown> {
  // MV3 2-step injection: files first, then func + args (Chrome disallows files + args in one call)
  const filesInj: ExecuteFilesInjection = {
    target: { tabId },
    world,
    injectImmediately: true,
    files: [file],
  };
  const funcInj: ExecuteFuncInjection<TArgs, TReturn> = {
    target: { tabId },
    world,
    injectImmediately: true,
    func,
    args,
  };
  if (scripting) {
    await scripting.executeScript(filesInj);
    return scripting.executeScript(funcInj);
  }
  await chrome.scripting.executeScript(filesInj);
  return chrome.scripting.executeScript(funcInj);
}

export async function injectFrameworkProbe(
  params: InjectProbeParams,
): Promise<Result<unknown, BugContextError>> {
  if (params.url !== undefined && isRestrictedUrl(params.url)) {
    return restrictedErr();
  }

  try {
    const results = await runTwoStepStep(
      params.scripting,
      params.tabId,
      "MAIN",
      "framework-probe.js",
      runFrameworkProbeInWorld,
      [params.sessionId, [...params.selectors], params.rect ?? null],
    );

    const first = Array.isArray(results) ? results[0] : undefined;
    const raw =
      typeof first === "object" && first !== null && "result" in first
        ? (first as { readonly result?: unknown }).result
        : undefined;
    return ok(raw);
  } catch (error) {
    const code =
      classifyInjectionError(error) === "RESTRICTED_PAGE" ? "RESTRICTED_PAGE" : "PROBE_FAILED";
    const msg = unknownToErrorMessage(error);
    return err(
      new BugContextError({
        code,
        context: "background",
        message: `Probe failed: ${msg}`,
        causeDetail: msg,
      }),
    );
  }
}

export async function injectCaptureScripts(
  params: InjectCaptureParams,
): Promise<Result<void, BugContextError>> {
  if (params.url !== undefined && isRestrictedUrl(params.url)) {
    return restrictedErr();
  }

  try {
    const steps: ReadonlyArray<
      readonly ["MAIN" | "ISOLATED", string, (sid: string, tok: string, mask: boolean) => void]
    > = [
      ["MAIN", "capture-main.js", armMainInWorld],
      ["ISOLATED", "capture-isolated.js", armIsolatedInWorld],
    ];
    for (const [world, file, func] of steps) {
      await runTwoStepStep(params.scripting, params.tabId, world, file, func, [
        params.sessionId,
        params.channelToken,
        params.maskEmails,
      ]);
    }

    return ok(undefined);
  } catch (error) {
    const code = classifyInjectionError(error);
    const msg = unknownToErrorMessage(error);
    return err(
      new BugContextError({
        code,
        context: "background",
        message: code === "RESTRICTED_PAGE" ? "Restricted page." : `Inject failed: ${msg}`,
        causeDetail: msg,
      }),
    );
  }
}
