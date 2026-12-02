import type { BugBundleV11, BuildBundleOptions, CaptureSession } from "@/contracts";
import { BUNDLE_SCHEMA_VERSION, EXTENSION_VERSION } from "@/contracts/version";
import { extractNormalizedRejections } from "./dedupe";
import { sanitizeFrameworkContext } from "./framework-sanitize";
import { countRedactionTotal } from "./redaction-counts";

export function buildBugBundle(
  session: CaptureSession,
  options: BuildBundleOptions | string = {},
): BugBundleV11 {
  const opts: BuildBundleOptions = typeof options === "string" ? { version: options } : options;
  const byClass = { ...session.health.redactionsByClass };

  const effectiveSession: CaptureSession = opts.omitScreenshot
    ? (() => {
        const { screenshot: _dropped, ...rest } = session;
        return rest;
      })()
    : session;

  const rejections = extractNormalizedRejections(effectiveSession.consoleIssues);
  const sanitizedFramework = opts.framework
    ? (() => {
        const { sessionId: _sid, ...rest } = sanitizeFrameworkContext(opts.framework);
        return rest;
      })()
    : undefined;

  return {
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    session: effectiveSession,
    redaction: {
      totals: countRedactionTotal(byClass),
      byClass,
    },
    generator: {
      name: "BugContext AI",
      version: opts.version ?? EXTENSION_VERSION,
    },
    ...(sanitizedFramework ? { framework: sanitizedFramework } : {}),
    ...(rejections.length > 0 ? { rejections } : {}),
    ...(opts.annotations ? { annotations: opts.annotations } : {}),
    ...(opts.playwrightSpec !== undefined ? { playwrightSpec: opts.playwrightSpec } : {}),
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatZipFilename(timestampMs: number): string {
  const d = new Date(timestampMs);
  const datePart = `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}`;
  const timePart = `${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}`;
  return `bugcontext-${datePart}-${timePart}.zip`;
}
