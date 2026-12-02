import type { ConsoleIssueLevel, MainBridgePayload } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { redactString, redactUrl } from "@/domain/redact";
import { serializeConsoleArgs } from "./safe-serialize";

export interface ConsoleHookOptions {
  readonly emit: (payload: MainBridgePayload) => void;
  readonly maskEmails: boolean;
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

  const emitConsole = (level: ConsoleIssueLevel, rawMsg: string, stack?: string): void => {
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
      const urlRes = redactUrl(window.location.href, { maskEmails });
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

      const origError = console.error;
      const origWarn = console.warn;

      console.error = function wrappedConsoleError(...args: unknown[]): void {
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
            origError.call(console, "[BugContext] console.error hook failure:", emitErr);
          }
        }
        origError.apply(console, args);
      };

      console.warn = function wrappedConsoleWarn(...args: unknown[]): void {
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
            origWarn.call(console, "[BugContext] console.warn hook failure:", emitErr);
          }
        }
        origWarn.apply(console, args);
      };

      window.addEventListener(
        "error",
        (event: Event) => {
          if (event instanceof ErrorEvent) {
            const stack =
              event.error instanceof Error
                ? event.error.stack
                : `${event.filename}:${event.lineno}:${event.colno}`;
            emitConsole("uncaught", event.message || "Uncaught error", stack);
            return;
          }
          const target = event.target;
          if (target instanceof Element) {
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

      window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
        const reason = event.reason;
        const msg =
          reason instanceof Error
            ? `${reason.name}: ${reason.message}`
            : serializeConsoleArgs([reason]);
        const stack = reason instanceof Error ? reason.stack : undefined;
        emitConsole("rejection", msg || "Unhandled promise rejection", stack);
      });

      const origPush = history.pushState.bind(history);
      const origReplace = history.replaceState.bind(history);

      history.pushState = function wrappedPushState(
        data: unknown,
        unused: string,
        url?: string | URL | null,
      ): void {
        origPush(data, unused, url);
        emitNav("pushState");
      };

      history.replaceState = function wrappedReplaceState(
        data: unknown,
        unused: string,
        url?: string | URL | null,
      ): void {
        origReplace(data, unused, url);
        emitNav("replaceState");
      };

      window.addEventListener("popstate", () => emitNav("popstate"));
      window.addEventListener("hashchange", () => emitNav("hashchange"));
    },
    setMaskEmails(nextMaskEmails: boolean): void {
      maskEmails = nextMaskEmails;
    },
  };
}
