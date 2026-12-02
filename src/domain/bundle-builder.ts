import type { BugBundle, CaptureSession } from "@/contracts";
import { countRedactionTotal } from "./redaction-counts";

export function buildBugBundle(session: CaptureSession, version = "1.0.1"): BugBundle {
  const byClass = { ...session.health.redactionsByClass };
  return {
    schemaVersion: 1,
    session,
    redaction: {
      totals: countRedactionTotal(byClass),
      byClass,
    },
    generator: {
      name: "BugContext AI",
      version,
    },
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
