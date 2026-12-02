import {
  collectKeyNames,
  isProbeRecord,
  isReadableComponentName,
  MAX_COMPONENT_CHAIN,
  type FrameworkReaderResult,
  type ProbeRecord,
  type ProbeWindowLike,
} from "./types";
import { walkBoundedChain } from "./walk";

const REACT_IGNORED_KEYS = new Set(["children", "key", "ref"]);

function findReactFiberKey(el: ProbeRecord): string | undefined {
  for (const key of Object.keys(el)) {
    if (key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")) {
      return key;
    }
  }
  return undefined;
}

function readDevtoolsReactVersion(win: ProbeWindowLike): string | undefined {
  try {
    const hook = win.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    if (!isProbeRecord(hook)) {
      return undefined;
    }
    const renderers = hook["renderers"];
    if (renderers instanceof Map) {
      for (const renderer of renderers.values()) {
        if (isProbeRecord(renderer) && typeof renderer["version"] === "string") {
          return renderer["version"].slice(0, 32);
        }
      }
    }
  } catch {
    // Ignore restricted devtools hook access
  }
  return undefined;
}

function extractReactTypeName(typeVal: unknown): unknown {
  if (typeof typeVal === "function") {
    const fnRec = typeVal as unknown as ProbeRecord;
    return fnRec["displayName"] ?? fnRec["name"];
  }
  if (isProbeRecord(typeVal)) {
    const inner = typeVal["type"] ?? typeVal["render"];
    if (typeof inner === "function") {
      const innerFn = inner as unknown as ProbeRecord;
      return typeVal["displayName"] ?? innerFn["displayName"] ?? innerFn["name"];
    }
    if (isProbeRecord(inner)) {
      return typeVal["displayName"] ?? inner["displayName"] ?? inner["name"];
    }
    return typeVal["displayName"] ?? typeVal["name"];
  }
  return undefined;
}

export function readReactContext(
  el: ProbeRecord,
  win: ProbeWindowLike,
): FrameworkReaderResult | null {
  const fiberKey = findReactFiberKey(el);
  if (!fiberKey) {
    return null;
  }

  const componentChain: string[] = [];
  const stateKeys: string[] = [];
  const frameworkVersion = readDevtoolsReactVersion(win);

  walkBoundedChain(el[fiberKey], "return", (fiber) => {
    if (componentChain.length >= MAX_COMPONENT_CHAIN) {
      return false;
    }
    const rawName = extractReactTypeName(fiber["type"]);
    if (isReadableComponentName(rawName)) {
      componentChain.push(rawName.trim().slice(0, 64));
      if (stateKeys.length === 0) {
        collectKeyNames(
          fiber["memoizedProps"],
          stateKeys,
          undefined,
          (k) => REACT_IGNORED_KEYS.has(k) || k.startsWith("__"),
        );
      }
    }
    return true;
  });

  return {
    framework: componentChain.length > 0 ? "react" : "unknown",
    ...(frameworkVersion ? { frameworkVersion } : {}),
    componentChain,
    stateKeys,
  };
}
