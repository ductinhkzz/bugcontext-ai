import type { FrameworkContext } from "@/contracts";
import { countRedactionTotal } from "./redaction-counts";
import { redactString, redactUrl, type RedactOptions } from "./redact";

export function sanitizeFrameworkContext(
  ctx: FrameworkContext,
  opts: RedactOptions = { maskEmails: true },
): FrameworkContext {
  let redactions = ctx.redactions ?? 0;

  const sanitizeField = (val: string, maxLen: number): string => {
    const res = redactString(val, opts);
    redactions += countRedactionTotal(res.counts);
    return res.text.slice(0, maxLen);
  };

  const componentChain = ctx.componentChain
    .slice(0, 8)
    .map((name) => sanitizeField(name, 64))
    .filter((s) => s.length > 0);

  const stateKeys = ctx.stateKeys
    .slice(0, 10)
    .map((k) => sanitizeField(k, 64))
    .filter((s) => s.length > 0);

  const frameworkVersion =
    ctx.frameworkVersion !== undefined ? sanitizeField(ctx.frameworkVersion, 32) : undefined;
  const rootSelector =
    ctx.rootSelector !== undefined ? sanitizeField(ctx.rootSelector, 64) : undefined;

  let nextjs = ctx.nextjs;
  if (nextjs) {
    const route = nextjs.route
      ? redactUrl(nextjs.route.split(/[?#]/)[0] ?? nextjs.route, opts).url.slice(0, 200)
      : undefined;
    const version = nextjs.version !== undefined ? sanitizeField(nextjs.version, 32) : undefined;
    nextjs = {
      router: nextjs.router,
      routeIsPattern: nextjs.routeIsPattern,
      ...(version !== undefined ? { version } : {}),
      ...(route !== undefined ? { route } : {}),
    };
  }

  return {
    version: 1,
    sessionId: ctx.sessionId,
    probedAt: ctx.probedAt,
    status: ctx.status,
    framework: ctx.framework,
    componentChain,
    stateKeys,
    redactions,
    ...(frameworkVersion !== undefined ? { frameworkVersion } : {}),
    ...(rootSelector !== undefined ? { rootSelector } : {}),
    ...(nextjs ? { nextjs } : {}),
  };
}
