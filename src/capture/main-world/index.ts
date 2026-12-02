import { createBridgeEmitter, type BridgeConfig } from "./bridge-emitter";
import { MAIN_ARM_SYMBOL, MAIN_STATE_SYMBOL, type MainArmFn } from "./config";
import { createConsoleAndNavHook, type ConsoleHookController } from "./console-hook";
import { createNetworkHook, type NetworkHookController } from "./network-hook";

interface MainGlobalState {
  config: BridgeConfig | null;
  networkHook: NetworkHookController;
  consoleHook: ConsoleHookController;
}

type GlobalWithSymbols = typeof globalThis & {
  [MAIN_ARM_SYMBOL]?: MainArmFn;
  [MAIN_STATE_SYMBOL]?: MainGlobalState;
};

const g = globalThis as GlobalWithSymbols;

if (!g[MAIN_STATE_SYMBOL]) {
  let activeConfig: BridgeConfig | null = null;
  const emit = createBridgeEmitter(() => activeConfig);
  const networkHook = createNetworkHook({
    targetWindow: window,
    emit,
    maskEmails: true,
  });
  const consoleHook = createConsoleAndNavHook({
    emit,
    maskEmails: true,
  });

  const state: MainGlobalState = {
    get config() {
      return activeConfig;
    },
    set config(next: BridgeConfig | null) {
      activeConfig = next;
    },
    networkHook,
    consoleHook,
  };
  g[MAIN_STATE_SYMBOL] = state;
}

g[MAIN_ARM_SYMBOL] = (sessionId: string, channelToken: string, maskEmails = true): void => {
  const state = g[MAIN_STATE_SYMBOL];
  if (!state) return;
  state.config = { sessionId, channelToken, maskEmails };
  state.networkHook.setMaskEmails(maskEmails);
  state.consoleHook.setMaskEmails(maskEmails);
  state.networkHook.install();
  state.consoleHook.install();
  state.networkHook.backfillResourceFailures();
};
