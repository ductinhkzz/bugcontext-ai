import { saveFrameworkContext } from "@/adapters/session-extras-keys";
import {
  getDefaultSessionArea,
  type SessionStorageAreaLike,
} from "@/adapters/storage-session-reader";
import type { DiagnosticsEntry, ElementRef, FrameworkContext } from "@/contracts";
import { parseFrameworkContext } from "@/contracts/runtime-validators-extras";
import { injectFrameworkProbe, type ProbeScriptingApiLike } from "./injector";

export interface RunProbeForPickParams {
  readonly tabId: number;
  readonly sessionId: string;
  readonly element: ElementRef;
  readonly includeFrameworkContext: boolean;
  readonly url?: string | undefined;
}

export interface FrameworkProbeRunner {
  runProbeForPick: (params: RunProbeForPickParams) => Promise<FrameworkContext | null>;
}

export interface FrameworkProbeRunnerDeps {
  readonly storageArea?: SessionStorageAreaLike | undefined;
  readonly injectProbe?: typeof injectFrameworkProbe | undefined;
  readonly scripting?: ProbeScriptingApiLike | undefined;
  readonly onDiagnostic?: ((tabId: number, entry: DiagnosticsEntry) => Promise<void>) | undefined;
  readonly nowFn?: (() => number) | undefined;
}

export function createFrameworkProbeRunner(
  deps: FrameworkProbeRunnerDeps = {},
): FrameworkProbeRunner {
  const injectProbe = deps.injectProbe ?? injectFrameworkProbe;
  const nowFn = deps.nowFn ?? Date.now;

  const fail = async (tabId: number, message: string): Promise<null> => {
    if (deps.onDiagnostic) {
      await deps.onDiagnostic(tabId, {
        at: nowFn(),
        code: "PROBE_FAILED",
        context: "background",
        message: message.slice(0, 400),
        recoverable: true,
      });
    }
    return null;
  };

  return {
    async runProbeForPick(params): Promise<FrameworkContext | null> {
      if (!params.includeFrameworkContext) return null;

      const probeRes = await injectProbe({
        tabId: params.tabId,
        sessionId: params.sessionId,
        selectors: [params.element.primary, ...params.element.fallbacks],
        rect: params.element.rect,
        url: params.url,
        scripting: deps.scripting,
      });
      if (!probeRes.ok) return fail(params.tabId, probeRes.error.message);

      const parsed = parseFrameworkContext(probeRes.value, params.sessionId);
      if (!parsed) return fail(params.tabId, "Invalid probe payload");

      const saved = await saveFrameworkContext(
        params.tabId,
        parsed,
        deps.storageArea ?? getDefaultSessionArea(),
      );
      return saved.ok ? parsed : fail(params.tabId, saved.error.message);
    },
  };
}
