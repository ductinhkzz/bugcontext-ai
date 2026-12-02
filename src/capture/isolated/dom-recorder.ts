import type { ReproStep, ReproStepKind } from "@/contracts";
import { extractElementDescriptor, isSensitiveElement, type DomElementLike } from "./dom-extractor";

export type RawReproStep = Omit<ReproStep, "seq">;

export interface DomRecorderOptions {
  readonly maskEmails: boolean;
  readonly isPickerActive: () => boolean;
  readonly onStep: (step: RawReproStep) => void;
}

export interface DomRecorderController {
  install: () => void;
  destroy: () => void;
  setMaskEmails: (maskEmails: boolean) => void;
}

const INPUT_DEBOUNCE_MS = 500;
const RECORDED_KEYS = new Set(["Enter", "Escape", "Tab"]);

function isDomElement(node: EventTarget | null): node is Element & DomElementLike {
  return typeof Element !== "undefined" && node instanceof Element;
}

function resolveActionTarget(rawTarget: EventTarget | null): (Element & DomElementLike) | null {
  if (!isDomElement(rawTarget)) {
    return null;
  }
  if (rawTarget.closest("[data-bugcontext-picker='true']")) {
    return null;
  }
  const interactive = rawTarget.closest(
    "button, a, input, select, textarea, [role='button'], [role='link'], [role='menuitem'], [role='tab'], [data-testid], [data-test], [data-cy], [data-qa]",
  );
  if (interactive && isDomElement(interactive)) {
    return interactive;
  }
  return rawTarget;
}

export function createDomRecorder(opts: DomRecorderOptions): DomRecorderController {
  let installed = false;
  let maskEmails = opts.maskEmails;
  const inputTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

  const emitStep = (kind: ReproStepKind, target: DomElementLike, detail?: string): void => {
    if (isSensitiveElement(target)) {
      return;
    }
    const ref = extractElementDescriptor(target, { maskEmails });
    opts.onStep({
      at: Date.now(),
      kind,
      target: ref,
      ...(detail ? { detail: detail.slice(0, 160) } : {}),
      repeatCount: 1,
    });
  };

  const handleClick = (event: Event): void => {
    if (opts.isPickerActive()) return;
    const target = resolveActionTarget(event.target);
    if (!target) return;
    emitStep("click", target);
  };

  const handleChange = (event: Event): void => {
    if (opts.isPickerActive()) return;
    const target = isDomElement(event.target) ? event.target : null;
    if (!target || target.closest("[data-bugcontext-picker='true']")) return;
    emitStep("change", target);
  };

  const handleInput = (event: Event): void => {
    if (opts.isPickerActive()) return;
    const target = isDomElement(event.target) ? event.target : null;
    if (!target || target.closest("[data-bugcontext-picker='true']")) return;
    if (isSensitiveElement(target)) return;

    const existing = inputTimers.get(target);
    if (existing !== undefined) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      inputTimers.delete(target);
      emitStep("input", target);
    }, INPUT_DEBOUNCE_MS);
    inputTimers.set(target, timer);
  };

  const handleSubmit = (event: Event): void => {
    if (opts.isPickerActive()) return;
    const target = isDomElement(event.target) ? event.target : null;
    if (!target || target.closest("[data-bugcontext-picker='true']")) return;
    emitStep("submit", target);
  };

  const handleKeydown = (event: KeyboardEvent): void => {
    if (opts.isPickerActive()) return;
    if (!RECORDED_KEYS.has(event.key)) return;
    const target = resolveActionTarget(event.target);
    if (!target) return;
    emitStep("key", target, event.key);
  };

  return {
    setMaskEmails(next: boolean): void {
      maskEmails = next;
    },

    install(): void {
      if (installed) return;
      installed = true;
      const listenerOpts: AddEventListenerOptions = { capture: true, passive: true };
      document.addEventListener("click", handleClick, listenerOpts);
      document.addEventListener("change", handleChange, listenerOpts);
      document.addEventListener("input", handleInput, listenerOpts);
      document.addEventListener("submit", handleSubmit, listenerOpts);
      document.addEventListener("keydown", handleKeydown, listenerOpts);
    },

    destroy(): void {
      if (!installed) return;
      installed = false;
      const listenerOpts: EventListenerOptions = { capture: true };
      document.removeEventListener("click", handleClick, listenerOpts);
      document.removeEventListener("change", handleChange, listenerOpts);
      document.removeEventListener("input", handleInput, listenerOpts);
      document.removeEventListener("submit", handleSubmit, listenerOpts);
      document.removeEventListener("keydown", handleKeydown, listenerOpts);
    },
  };
}
