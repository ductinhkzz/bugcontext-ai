import type {
  ContentToBgMessage,
  Environment,
  EventBatch,
  NetworkFailure,
  RawConsoleEvent,
} from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import type { RawReproStep } from "./dom-recorder";

export interface BatchSenderOptions {
  readonly sessionId: string;
  readonly getEnvironment: () => Environment;
  readonly sendMessage: (msg: ContentToBgMessage) => Promise<void>;
}

export interface BatchSender {
  enqueueStep: (step: RawReproStep) => void;
  enqueueNetworkFailure: (
    failure: NetworkFailure,
    redactionsByClass: Record<string, number>,
  ) => void;
  enqueueConsoleEvent: (event: RawConsoleEvent) => void;
  incrementHookError: () => void;
  incrementInvalidBridgeMessage: () => void;
  flush: () => Promise<void>;
  destroy: () => void;
}

const FLUSH_INTERVAL_MS = 1000;
const MAX_BUFFERED_EVENTS = 50;
const RETRY_DELAYS_MS = [150, 450, 1350] as const;

function mergeCounts(
  target: Record<string, number>,
  incoming: Record<string, number>,
): Record<string, number> {
  for (const [k, v] of Object.entries(incoming)) {
    if (typeof v === "number" && v > 0) {
      target[k] = (target[k] ?? 0) + v;
    }
  }
  return target;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createBatchSender(opts: BatchSenderOptions): BatchSender {
  let steps: RawReproStep[] = [];
  let networkFailures: NetworkFailure[] = [];
  let consoleEvents: RawConsoleEvent[] = [];
  let hookErrors = 0;
  let invalidBridgeMessages = 0;
  let redactionsByClass: Record<string, number> = {};
  let envSent = false;
  let destroyed = false;
  let droppedBatches = 0;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> = Promise.resolve();

  const totalBuffered = (): number => steps.length + networkFailures.length + consoleEvents.length;

  const hasPending = (): boolean =>
    totalBuffered() > 0 || hookErrors > 0 || invalidBridgeMessages > 0;

  const scheduleFlush = (): void => {
    if (destroyed || flushTimer !== null) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flush();
    }, FLUSH_INTERVAL_MS);
  };

  const sendWithRetry = async (msg: EventBatch): Promise<void> => {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        await opts.sendMessage(msg);
        return;
      } catch (err) {
        lastErr = err;
        const delay = RETRY_DELAYS_MS[attempt];
        if (delay === undefined) {
          break;
        }
        await sleep(delay);
      }
    }
    throw lastErr;
  };

  const flush = (): Promise<void> => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }

    if (!hasPending()) {
      return inFlight;
    }

    const batchSteps = steps.slice(0, 100);
    steps = steps.slice(100);
    const batchNetwork = networkFailures.slice(0, 50);
    networkFailures = networkFailures.slice(50);
    const batchConsole = consoleEvents.slice(0, 100);
    consoleEvents = consoleEvents.slice(100);
    const batchHookErrors = hookErrors;
    hookErrors = 0;
    const batchInvalidBridge = invalidBridgeMessages;
    invalidBridgeMessages = 0;
    const batchRedactions = redactionsByClass;
    redactionsByClass = {};

    const payload: EventBatch = {
      type: "INGEST_BATCH",
      sessionId: opts.sessionId,
      ...(!envSent ? { tabEnv: opts.getEnvironment() } : {}),
      steps: batchSteps,
      networkFailures: batchNetwork,
      consoleEvents: batchConsole,
      hookErrors: batchHookErrors,
      invalidBridgeMessages: batchInvalidBridge,
      redactionsByClass: batchRedactions,
    };
    envSent = true;

    const runSend = (): Promise<void> => sendWithRetry(payload);
    inFlight = inFlight.then(runSend, runSend).catch((err) => {
      droppedBatches += 1;
      console.warn(
        `[BugContext] Dropped batch #${droppedBatches} after retries:`,
        unknownToErrorMessage(err),
      );
    });

    if (hasPending() && !destroyed) {
      scheduleFlush();
    }

    return inFlight;
  };

  const maybeTriggerFlush = (): void => {
    if (destroyed) return;
    if (totalBuffered() >= MAX_BUFFERED_EVENTS) {
      void flush();
    } else {
      scheduleFlush();
    }
  };

  const onPageHide = (): void => {
    void flush();
  };

  const onVisibilityChange = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      void flush();
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", onPageHide);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  return {
    enqueueStep(step: RawReproStep): void {
      steps.push(step);
      maybeTriggerFlush();
    },

    enqueueNetworkFailure(failure: NetworkFailure, counts: Record<string, number>): void {
      networkFailures.push(failure);
      mergeCounts(redactionsByClass, counts);
      maybeTriggerFlush();
    },

    enqueueConsoleEvent(event: RawConsoleEvent): void {
      consoleEvents.push(event);
      maybeTriggerFlush();
    },

    incrementHookError(): void {
      hookErrors += 1;
      scheduleFlush();
    },

    incrementInvalidBridgeMessage(): void {
      invalidBridgeMessages += 1;
      scheduleFlush();
    },

    flush,

    destroy(): void {
      destroyed = true;
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", onPageHide);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    },
  };
}
