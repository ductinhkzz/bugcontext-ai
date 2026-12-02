import {
  collectKeyNames,
  isProbeRecord,
  isReadableComponentName,
  MAX_COMPONENT_CHAIN,
  type FrameworkReaderResult,
  type ProbeDocumentLike,
  type ProbeRecord,
} from "./types";
import { walkBoundedChain } from "./walk";

function readVue3Version(inst: unknown, doc: ProbeDocumentLike): string | undefined {
  if (isProbeRecord(inst)) {
    const appCtx = inst["appContext"];
    if (isProbeRecord(appCtx) && isProbeRecord(appCtx["app"])) {
      const ver = appCtx["app"]["version"];
      if (typeof ver === "string" && ver) {
        return ver.slice(0, 32);
      }
    }
  }
  try {
    const appEl = doc.querySelector("[data-v-app]");
    if (isProbeRecord(appEl) && isProbeRecord(appEl["__vue_app__"])) {
      const ver = appEl["__vue_app__"]["version"];
      if (typeof ver === "string" && ver) {
        return ver.slice(0, 32);
      }
    }
  } catch {
    // Ignore query failures
  }
  return undefined;
}

export function readVueContext(
  el: ProbeRecord,
  doc: ProbeDocumentLike,
): FrameworkReaderResult | null {
  if (el["__vueParentComponent"]) {
    const start = el["__vueParentComponent"];
    const componentChain: string[] = [];
    const stateKeys: string[] = [];
    const frameworkVersion = readVue3Version(start, doc);

    walkBoundedChain(start, "parent", (inst) => {
      if (componentChain.length >= MAX_COMPONENT_CHAIN) {
        return false;
      }
      const typeObj = inst["type"];
      const rawName = isProbeRecord(typeObj) ? (typeObj["name"] ?? typeObj["__name"]) : undefined;
      if (isReadableComponentName(rawName)) {
        componentChain.push(rawName.trim().slice(0, 64));
        if (stateKeys.length === 0) {
          const ignoreVueInternal = (k: string): boolean => k.startsWith("__") || k.startsWith("$");
          collectKeyNames(inst["props"], stateKeys, undefined, ignoreVueInternal);
          collectKeyNames(inst["setupState"], stateKeys, undefined, ignoreVueInternal);
        }
      }
      return true;
    });

    return {
      framework: componentChain.length > 0 ? "vue" : "unknown",
      ...(frameworkVersion ? { frameworkVersion } : {}),
      componentChain,
      stateKeys,
    };
  }

  if (el["__vue__"]) {
    const componentChain: string[] = [];
    const stateKeys: string[] = [];

    walkBoundedChain(el["__vue__"], "$parent", (vm) => {
      if (componentChain.length >= MAX_COMPONENT_CHAIN) {
        return false;
      }
      const opts = vm["$options"];
      const rawName = isProbeRecord(opts) ? (opts["name"] ?? opts["_componentTag"]) : undefined;
      if (isReadableComponentName(rawName)) {
        componentChain.push(rawName.trim().slice(0, 64));
        if (stateKeys.length === 0) {
          const ignoreVue2Internal = (k: string): boolean => k.startsWith("_") || k.startsWith("$");
          collectKeyNames(vm["$props"], stateKeys, undefined, ignoreVue2Internal);
          collectKeyNames(vm["$data"], stateKeys, undefined, ignoreVue2Internal);
        }
      }
      return true;
    });

    return {
      framework: componentChain.length > 0 ? "vue" : "unknown",
      frameworkVersion: "2",
      componentChain,
      stateKeys,
    };
  }

  return null;
}
