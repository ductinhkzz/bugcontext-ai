import type { ConsoleIssueLevel, MainBridgePayload } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { redactString, redactUrl } from "@/domain/redact";
import { coerceRejection } from "./rejection";
import { serializeConsoleArgs } from "./safe-serialize";

export interface ConsoleWindowLike {
  readonly location: { readonly href: string };
  addEventListener: (type: string, listener: (event: Event) => void, capture?: boolean) => void;
  readonly history: {
    pushState: (data: unknown, unused: string, url?: string | URL | null) => void;
    replaceState: (data: unknown, unused: string, url?: string | URL | null) => void;
  };
  readonly consoleObj?: {
    error: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
  };
}

export interface ConsoleHookOptions {
  readonly emit: (payload: MainBridgePayload) => void;
  readonly maskEmails: boolean;
  readonly targetWindow?: ConsoleWindowLike | undefined;
}

export interface ConsoleHookController {
  install: () => void;
  setMaskEmails: (maskEmails: boolean) => void;
}

function extractStackFrames(stack?: string): string[] {
  if (!stack) return [];
  return stack
    .split("\n")
    .slice(1, 13)
    .map((line) => line.trim().slice(0, 300))
    .filter(Boolean);
}

export function createConsoleAndNavHook(opts: ConsoleHookOptions): ConsoleHookController {
  let installed = false;
  let maskEmails = opts.maskEmails;
  const targetWin: ConsoleWindowLike = opts.targetWindow ?? {
    location: window.location,
    addEventListener: window.addEventListener.bind(window),
    history,
    consoleObj: console,
  };
  const targetConsole = targetWin.consoleObj ?? console;

  const emitConsole = (
    level: ConsoleIssueLevel,
    rawMsg: string,
    stack?: string,
    rejection?: { readonly name: string; readonly nonError: boolean },
  ): void => {
    try {
      const redactedMsg = redactString(rawMsg, { maskEmails });
      const rawFrames = extractStackFrames(stack);
      const safeFrames = rawFrames.map((f) => redactString(f, { maskEmails }).text.slice(0, 300));
      opts.emit({
        type: "CONSOLE_EVENT",
        event: {
          at: Date.now(),
          level,
          message: (redactedMsg.text || "(empty error)").slice(0, 2000),
          stackFrames: safeFrames.slice(0, 12),
          redactionsByClass: redactedMsg.counts,
          ...(rejection ? { rejection } : {}),
        },
      });
    } catch (err) {
      opts.emit({
        type: "HOOK_ERROR",
        at: Date.now(),
        message: unknownToErrorMessage(err).slice(0, 300),
      });
    }
  };

  const emitNav = (trigger: "pushState" | "replaceState" | "popstate" | "hashchange"): void => {
    try {
      const urlRes = redactUrl(targetWin.location.href, { maskEmails });
      opts.emit({
        type: "NAV_EVENT",
        event: {
          at: Date.now(),
          url: urlRes.url.slice(0, 2048),
          trigger,
        },
      });
    } catch (err) {
      opts.emit({
        type: "HOOK_ERROR",
        at: Date.now(),
        message: unknownToErrorMessage(err).slice(0, 300),
      });
    }
  };

  return {
    install(): void {
      if (installed) return;
      installed = true;

      const origError = targetConsole.error;
      const origWarn = targetConsole.warn;

      targetConsole.error = function wrappedConsoleError(...args: unknown[]): void {
        try {
          const stack =
            args.find((a): a is Error => a instanceof Error)?.stack ?? new Error().stack;
          emitConsole("error", serializeConsoleArgs(args), stack);
        } catch (err) {
          try {
            opts.emit({
              type: "HOOK_ERROR",
              at: Date.now(),
              message: unknownToErrorMessage(err).slice(0, 300),
            });
          } catch (emitErr) {
            origError.call(targetConsole, "[BugContext] console.error hook failure:", emitErr);
          }
        }
        origError.apply(targetConsole, args);
      };

      targetConsole.warn = function wrappedConsoleWarn(...args: unknown[]): void {
        try {
          const stack =
            args.find((a): a is Error => a instanceof Error)?.stack ?? new Error().stack;
          emitConsole("warn", serializeConsoleArgs(args), stack);
        } catch (err) {
          try {
            opts.emit({
              type: "HOOK_ERROR",
              at: Date.now(),
              message: unknownToErrorMessage(err).slice(0, 300),
            });
          } catch (emitErr) {
            origWarn.call(targetConsole, "[BugContext] console.warn hook failure:", emitErr);
          }
        }
        origWarn.apply(targetConsole, args);
      };

      targetWin.addEventListener(
        "error",
        (event: Event) => {
          if (typeof ErrorEvent !== "undefined" && event instanceof ErrorEvent) {
            const stack =
              event.error instanceof Error
                ? event.error.stack
                : `${event.filename}:${event.lineno}:${event.colno}`;
            emitConsole("uncaught", event.message || "Uncaught error", stack);
            return;
          }
          const target = event.target;
          if (typeof Element !== "undefined" && target instanceof Element) {
            const srcAttr = target.getAttribute("src") ?? target.getAttribute("href") ?? "";
            const urlRes = srcAttr ? redactUrl(srcAttr, { maskEmails }).url : "unknown";
            emitConsole(
              "uncaught",
              `Resource failed to load: <${target.tagName.toLowerCase()}> ${urlRes}`,
            );
          }
        },
        true,
      );

      targetWin.addEventListener("unhandledrejection", (event: Event) => {
        try {
          const reason = (event as PromiseRejectionEvent).reason;
          const coerced = coerceRejection(reason);
          const safeName =
            redactString(coerced.name, { maskEmails }).text.slice(0, 64) || "NonErrorRejection";
          emitConsole("rejection", coerced.message, coerced.stack, {
            name: safeName,
            nonError: coerced.nonError,
          });
        } catch (err) {
          opts.emit({
            type: "HOOK_ERROR",
            at: Date.now(),
            message: unknownToErrorMessage(err).slice(0, 300),
          });
        }
      });

      const origPush = targetWin.history.pushState.bind(targetWin.history);
      const origReplace = targetWin.history.replaceState.bind(targetWin.history);

      targetWin.history.pushState = function wrappedPushState(
        data: unknown,
        unused: string,
        url?: string | URL | null,
      ): void {
        origPush(data, unused, url);
        emitNav("pushState");
      };

      targetWin.history.replaceState = function wrappedReplaceState(
        data: unknown,
        unused: string,
        url?: string | URL | null,
      ): void {
        origReplace(data, unused, url);
        emitNav("replaceState");
      };

      targetWin.addEventListener("popstate", () => emitNav("popstate"));
      targetWin.addEventListener("hashchange", () => emitNav("hashchange"));
    },
    setMaskEmails(nextMaskEmails: boolean): void {
      maskEmails = nextMaskEmails;
    },
  };
}
