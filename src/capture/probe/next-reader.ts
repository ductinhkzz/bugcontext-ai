import type { NextjsContext } from "@/contracts";
import { isProbeRecord, type ProbeDocumentLike, type ProbeWindowLike } from "./types";

function stripQueryAndHash(raw: string): string {
  return (raw.split(/[?#]/)[0] ?? raw).slice(0, 200);
}

export function readNextContext(
  doc: ProbeDocumentLike,
  win: ProbeWindowLike,
): NextjsContext | undefined {
  try {
    const nextWin = isProbeRecord(win.next) ? win.next : undefined;
    const nextData = isProbeRecord(win.__NEXT_DATA__) ? win.__NEXT_DATA__ : undefined;
    const hasNextRoot = doc.getElementById("__next") !== null;
    const hasAnnouncer = doc.querySelector("next-route-announcer") !== null;

    if (!nextWin && !nextData && !hasNextRoot && !hasAnnouncer) {
      return undefined;
    }

    const version =
      typeof nextWin?.["version"] === "string" && nextWin["version"]
        ? nextWin["version"].slice(0, 32)
        : undefined;

    if (typeof nextData?.["page"] === "string" && nextData["page"]) {
      return {
        ...(version ? { version } : {}),
        router: "pages",
        route: stripQueryAndHash(nextData["page"]),
        routeIsPattern: true,
      };
    }

    if (hasAnnouncer) {
      const rawPath = typeof win.location?.pathname === "string" ? win.location.pathname : "/";
      return {
        ...(version ? { version } : {}),
        router: "app",
        route: stripQueryAndHash(rawPath),
        routeIsPattern: false,
      };
    }

    return {
      ...(version ? { version } : {}),
      router: "unknown",
      routeIsPattern: false,
    };
  } catch {
    return undefined;
  }
}
