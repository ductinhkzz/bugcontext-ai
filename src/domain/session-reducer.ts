import type {
  CaptureSession,
  Environment,
  EventBatch,
  ExtensionSettings,
  RedactionCounts,
  ReproStep,
} from "@/contracts";
import { isRedactionClass } from "@/contracts/runtime-validators";
import { collapseSteps } from "./collapse-steps";
import { upsertConsoleIssue } from "./dedupe";
import { mergeRedactionCounts } from "./redaction-counts";

const MAX_SESSION_ITEMS = 500;
const MAX_SESSION_BYTES = 2 * 1024 * 1024;

export interface CreateEmptySessionParams {
  readonly sessionId: string;
  readonly tabId: number;
  readonly origin: string;
  readonly startedAt: number;
  readonly env: Environment;
}

export function createEmptySession(params: CreateEmptySessionParams): CaptureSession {
  return {
    sessionId: params.sessionId,
    tabId: params.tabId,
    origin: params.origin,
    state: "ARMED",
    startedAt: params.startedAt,
    lastActivityAt: params.startedAt,
    nextSeq: 1,
    env: params.env,
    steps: [],
    networkFailures: [],
    consoleIssues: [],
    health: {
      eventsCaptured: 0,
      eventsDropped: 0,
      hookErrors: 0,
      invalidBridgeMessages: 0,
      injectionFailures: 0,
      quotaEvictions: 0,
      redactionsByClass: {},
      recentErrors: [],
    },
  };
}

function toTypedCounts(raw: Record<string, number>): RedactionCounts {
  const out: RedactionCounts = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v > 0 && isRedactionClass(k)) {
      out[k] = v;
    }
  }
  return out;
}

export function applyEventBatch(
  session: CaptureSession,
  batch: EventBatch,
  settings: ExtensionSettings,
): CaptureSession {
  let nextSeq = session.nextSeq;
  const incomingSteps: ReproStep[] = batch.steps.map((s) => {
    const seq = nextSeq;
    nextSeq += 1;
    return {
      ...s,
      seq,
    };
  });

  const mergedSteps = collapseSteps([...session.steps, ...incomingSteps], settings.stepLimit);

  const seenNetIds = new Set(session.networkFailures.map((n) => n.id));
  const newNetwork = batch.networkFailures.filter((n) => !seenNetIds.has(n.id));
  const mergedNetwork = [...session.networkFailures, ...newNetwork];

  let mergedConsole = session.consoleIssues;
  for (const rawConsole of batch.consoleEvents) {
    mergedConsole = upsertConsoleIssue(mergedConsole, rawConsole, rawConsole.at);
  }

  let redactions = mergeRedactionCounts(
    session.health.redactionsByClass,
    toTypedCounts(batch.redactionsByClass),
  );
  for (const c of batch.consoleEvents) {
    redactions = mergeRedactionCounts(redactions, toTypedCounts(c.redactionsByClass));
  }

  const batchCount = batch.steps.length + newNetwork.length + batch.consoleEvents.length;
  const latestAt = Math.max(
    session.lastActivityAt,
    ...incomingSteps.map((s) => s.at),
    ...newNetwork.map((n) => n.at),
    ...batch.consoleEvents.map((c) => c.at),
  );

  return enforceSessionCaps({
    ...session,
    env: batch.tabEnv ?? session.env,
    nextSeq,
    lastActivityAt: latestAt,
    steps: mergedSteps,
    networkFailures: mergedNetwork,
    consoleIssues: mergedConsole,
    health: {
      ...session.health,
      eventsCaptured: session.health.eventsCaptured + batchCount,
      hookErrors: session.health.hookErrors + batch.hookErrors,
      invalidBridgeMessages: session.health.invalidBridgeMessages + batch.invalidBridgeMessages,
      redactionsByClass: redactions,
    },
  });
}

function estimatePayloadBytes(session: CaptureSession): number {
  return JSON.stringify({
    steps: session.steps,
    networkFailures: session.networkFailures,
    consoleIssues: session.consoleIssues,
  }).length;
}

function shiftOldestItem(
  steps: ReproStep[],
  networkFailures: CaptureSession["networkFailures"],
  consoleIssues: CaptureSession["consoleIssues"],
): boolean {
  if (steps.length > 0) {
    steps.shift();
    return true;
  }
  if (networkFailures.length > 0) {
    networkFailures.shift();
    return true;
  }
  if (consoleIssues.length > 0) {
    consoleIssues.shift();
    return true;
  }
  return false;
}

export function enforceSessionCaps(session: CaptureSession): CaptureSession {
  const steps = [...session.steps];
  const networkFailures = [...session.networkFailures];
  const consoleIssues = [...session.consoleIssues];
  let dropped = 0;

  while (steps.length + networkFailures.length + consoleIssues.length > MAX_SESSION_ITEMS) {
    if (!shiftOldestItem(steps, networkFailures, consoleIssues)) {
      break;
    }
    dropped += 1;
  }

  let candidate: CaptureSession = {
    ...session,
    steps,
    networkFailures,
    consoleIssues,
  };

  while (estimatePayloadBytes(candidate) > MAX_SESSION_BYTES) {
    if (!shiftOldestItem(steps, networkFailures, consoleIssues)) {
      break;
    }
    dropped += 1;
    candidate = {
      ...candidate,
      steps: [...steps],
      networkFailures: [...networkFailures],
      consoleIssues: [...consoleIssues],
    };
  }

  if (dropped === 0) {
    return candidate;
  }

  return {
    ...candidate,
    health: {
      ...candidate.health,
      eventsDropped: candidate.health.eventsDropped + dropped,
      quotaEvictions: candidate.health.quotaEvictions + 1,
    },
  };
}

export function selectLruEvictionTarget(
  sessions: readonly CaptureSession[],
  activeTabId: number | undefined,
): CaptureSession | undefined {
  const inactive = sessions.filter((s) => s.tabId !== activeTabId);
  if (inactive.length === 0) {
    return undefined;
  }
  return inactive.reduce((oldest, curr) =>
    curr.lastActivityAt < oldest.lastActivityAt ? curr : oldest,
  );
}
