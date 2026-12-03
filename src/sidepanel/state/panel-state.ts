import type { CaptureSession, PromptDocument } from "@/contracts";

export type PanelTabId = "steps" | "network" | "console" | "preview";

export type PanelStatusId =
  | "S0"
  | "S1"
  | "S2"
  | "S3"
  | "S4"
  | "S5"
  | "S6"
  | "S8"
  | "S10"
  | "S11"
  | "S12"
  | "S13"
  | "S14"
  | "S15"
  | "S16"
  | "S17"
  | "S18"
  | "S19";

export type NoticeSeverity = "neutral" | "info" | "success" | "warn" | "danger";

export interface TransientNotice {
  readonly code: "S8_COPY_REJECTED" | "S10_EXPORT_FAILED" | "S13_CAPTURE_GRANT_LOST";
  readonly message: string;
}

export interface StatusStripPresentation {
  readonly stateId: PanelStatusId;
  readonly label: string;
  readonly severity: NoticeSeverity;
  readonly actionKind?:
    | "stop"
    | "clear"
    | "cancel-pick"
    | "done-annotate"
    | "retry-copy"
    | "dismiss-quota";
  readonly actionLabel?: string;
}

export interface PanelDerivationInput {
  readonly session: CaptureSession | null;
  readonly restrictedReason: boolean;
  readonly isArming: boolean;
  readonly isPicking: boolean;
  readonly isCapturing: boolean;
  readonly isAnnotating?: boolean | undefined;
  readonly annotatorDegraded?: boolean | undefined;
  readonly quotaNoticeDismissed: boolean;
  readonly transientNotice: TransientNotice | null;
  readonly promptDoc: PromptDocument | null;
}

export interface HeaderPillPresentation {
  readonly tone: "neutral" | "active" | "recording" | "paused" | "warn";
  readonly prefix: string;
  readonly hostMono?: string;
  readonly pulseDot: boolean;
  readonly headerActionKind?: "stop" | "clear" | "cancel-pick";
  readonly headerActionLabel?: string;
}

const CONTEXTUAL_ALERT_STATES: ReadonlySet<PanelStatusId> = new Set<PanelStatusId>([
  "S8",
  "S10",
  "S11",
  "S12",
  "S13",
  "S14",
  "S15",
  "S18",
  "S19",
]);

export function isContextualAlertState(stateId: PanelStatusId): boolean {
  return CONTEXTUAL_ALERT_STATES.has(stateId);
}

export function extractHostname(rawUrl?: string): string {
  if (!rawUrl) return "page";
  try {
    const parsed = new URL(rawUrl);
    return parsed.host || parsed.protocol.replace(":", "") || "page";
  } catch {
    return "page";
  }
}

export function hasCapturedData(session: CaptureSession | null): boolean {
  if (!session) return false;
  return (
    session.steps.length > 0 ||
    session.networkFailures.length > 0 ||
    session.consoleIssues.length > 0 ||
    session.screenshot !== undefined
  );
}

export function deriveStatusStrip(input: PanelDerivationInput): StatusStripPresentation {
  if (input.restrictedReason) {
    return {
      stateId: "S12",
      label: "Can't capture this page",
      severity: "info",
    };
  }

  if (input.isArming) {
    return {
      stateId: "S1",
      label: "Starting…",
      severity: "info",
    };
  }

  if (input.transientNotice) {
    if (input.transientNotice.code === "S8_COPY_REJECTED") {
      return {
        stateId: "S8",
        label: "Couldn't copy",
        severity: "warn",
        actionKind: "retry-copy",
        actionLabel: "Retry",
      };
    }
    if (input.transientNotice.code === "S10_EXPORT_FAILED") {
      return {
        stateId: "S10",
        label: "Export failed — try Copy instead",
        severity: "warn",
      };
    }
    if (input.transientNotice.code === "S13_CAPTURE_GRANT_LOST") {
      return {
        stateId: "S13",
        label: "Press Alt+Shift+S or click the toolbar icon to capture",
        severity: "warn",
      };
    }
  }

  const session = input.session;

  if (session && input.isCapturing) {
    return {
      stateId: "S5",
      label: "Capturing…",
      severity: "info",
    };
  }

  if (session && input.isPicking) {
    return {
      stateId: "S4",
      label: "Click an element on the page · Esc to cancel",
      severity: "info",
      actionKind: "cancel-pick",
      actionLabel: "Cancel pick",
    };
  }

  if (session && input.isAnnotating) {
    return {
      stateId: "S18",
      label: "Annotating · Redact regions burn in on export",
      severity: "info",
      actionKind: "done-annotate",
      actionLabel: "Done",
    };
  }

  if (input.annotatorDegraded) {
    return {
      stateId: "S19",
      label: "Annotator unavailable — screenshot and prompt unaffected",
      severity: "warn",
    };
  }

  if (!session) {
    return {
      stateId: "S0",
      label: "Not recording",
      severity: "neutral",
    };
  }

  if (session.state === "PAUSED_NEEDS_REARM") {
    return {
      stateId: "S11",
      label: "Paused after navigation. Click the toolbar icon to resume.",
      severity: "warn",
    };
  }

  if (session.state === "STOPPED") {
    return {
      stateId: "S16",
      label: `Stopped · ${session.steps.length} steps kept`,
      severity: "neutral",
      actionKind: "clear",
      actionLabel: "Clear",
    };
  }

  if (session.health.quotaEvictions > 0 && !input.quotaNoticeDismissed) {
    return {
      stateId: "S14",
      label: "Oldest events dropped to stay within memory limit",
      severity: "warn",
      actionKind: "dismiss-quota",
      actionLabel: "Dismiss",
    };
  }

  if (session.health.hookErrors > 0) {
    return {
      stateId: "S15",
      label: "Network capture limited on this page; console and steps still work",
      severity: "info",
      actionKind: "stop",
      actionLabel: "Stop",
    };
  }

  const host = extractHostname(session.env.url);
  if (!hasCapturedData(session)) {
    return {
      stateId: "S2",
      label: `Recording · ${host}`,
      severity: "success",
      actionKind: "stop",
      actionLabel: "Stop",
    };
  }

  return {
    stateId: "S3",
    label: `Recording · ${host}`,
    severity: "success",
    actionKind: "stop",
    actionLabel: "Stop",
  };
}

export function deriveHeaderPill(input: PanelDerivationInput): HeaderPillPresentation {
  if (input.restrictedReason) {
    return {
      tone: "warn",
      prefix: "Restricted",
      pulseDot: false,
    };
  }

  if (input.isArming) {
    return {
      tone: "active",
      prefix: "Starting…",
      pulseDot: false,
    };
  }

  const session = input.session;
  if (!session) {
    return {
      tone: "neutral",
      prefix: "Not recording",
      pulseDot: false,
    };
  }

  const hostMono = extractHostname(session.env.url);

  if (input.isCapturing) {
    return {
      tone: "active",
      prefix: "Capturing…",
      hostMono,
      pulseDot: false,
    };
  }

  if (input.isPicking) {
    return {
      tone: "active",
      prefix: "Picking…",
      hostMono,
      pulseDot: false,
      headerActionKind: "cancel-pick",
      headerActionLabel: "Cancel pick",
    };
  }

  if (session.state === "PAUSED_NEEDS_REARM") {
    return {
      tone: "paused",
      prefix: "Paused",
      hostMono,
      pulseDot: false,
    };
  }

  if (session.state === "STOPPED") {
    return {
      tone: "neutral",
      prefix: "Stopped",
      hostMono,
      pulseDot: false,
      headerActionKind: "clear",
      headerActionLabel: "Clear",
    };
  }

  return {
    tone: "recording",
    prefix: "Recording",
    hostMono,
    pulseDot: true,
    headerActionKind: "stop",
    headerActionLabel: "Stop",
  };
}

export function formatTrimSummary(doc: PromptDocument | null): string | null {
  if (!doc) return null;
  const t = doc.truncated;
  const parts: string[] = [];
  if (t.stepsDropped > 0) parts.push(`${t.stepsDropped} oldest steps`);
  if (t.consoleFramesTrimmed > 0) parts.push(`${t.consoleFramesTrimmed} console frames`);
  if (t.consoleDropped > 0) parts.push(`${t.consoleDropped} console issues`);
  if (t.networkBodiesTrimmed > 0) parts.push(`${t.networkBodiesTrimmed} request/response bodies`);
  if (t.networkDropped > 0) parts.push(`${t.networkDropped} network failures`);
  if (parts.length === 0) return null;
  return `Trimmed: ${parts.join(", ")}`;
}
