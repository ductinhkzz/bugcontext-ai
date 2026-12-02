import type { ElementRef } from "@/contracts";
import { extractElementDescriptor, type DomElementLike } from "./dom-extractor";

export interface ElementPickerOptions {
  readonly maskEmails: boolean;
  readonly onPicked: (element: ElementRef) => void;
  readonly onCancelled: () => void;
}

export interface ElementPickerController {
  start: () => void;
  cancel: () => void;
  isActive: () => boolean;
  hideForCapture: () => Promise<void>;
  restoreAfterCapture: () => void;
  setMaskEmails: (maskEmails: boolean) => void;
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

export function createElementPicker(opts: ElementPickerOptions): ElementPickerController {
  let active = false;
  let maskEmails = opts.maskEmails;
  let hostEl: HTMLDivElement | null = null;
  let highlightBox: HTMLDivElement | null = null;
  let labelChip: HTMLDivElement | null = null;
  let cancelBtn: HTMLButtonElement | null = null;
  let hoveredEl: Element | null = null;

  const updateHighlight = (target: Element | null): void => {
    hoveredEl = target;
    if (!highlightBox || !labelChip) return;

    if (!target || target === hostEl) {
      highlightBox.style.display = "none";
      labelChip.style.display = "none";
      return;
    }

    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) {
      highlightBox.style.display = "none";
      labelChip.style.display = "none";
      return;
    }

    highlightBox.style.display = "block";
    highlightBox.style.left = `${rect.left}px`;
    highlightBox.style.top = `${rect.top}px`;
    highlightBox.style.width = `${rect.width}px`;
    highlightBox.style.height = `${rect.height}px`;

    const descriptor = extractElementDescriptor(target as unknown as DomElementLike, {
      maskEmails,
    });
    labelChip.textContent = descriptor.primary;
    labelChip.style.display = "block";
    const chipTop = rect.top >= 28 ? rect.top - 26 : rect.top + 4;
    const chipLeft = Math.max(4, Math.min(window.innerWidth - 284, rect.left));
    labelChip.style.top = `${Math.max(4, chipTop)}px`;
    labelChip.style.left = `${chipLeft}px`;
  };

  const cleanup = (): void => {
    active = false;
    hoveredEl = null;
    document.removeEventListener("mousemove", handleMouseMove, true);
    document.removeEventListener("click", handleDocumentClick, true);
    document.removeEventListener("keydown", handleKeyDown, true);
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
    }
    hostEl = null;
    highlightBox = null;
    labelChip = null;
    cancelBtn = null;
  };

  const confirmTarget = (target: Element | null): void => {
    if (!target || target === hostEl) {
      cleanup();
      opts.onCancelled();
      return;
    }
    const ref = extractElementDescriptor(target as unknown as DomElementLike, { maskEmails });
    cleanup();
    opts.onPicked(ref);
  };

  const handleMouseMove = (event: MouseEvent): void => {
    if (!active || !hostEl) return;
    hostEl.style.pointerEvents = "none";
    const el = document.elementFromPoint(event.clientX, event.clientY);
    hostEl.style.pointerEvents = "auto";
    if (el && el !== hostEl && !hostEl.contains(el)) {
      updateHighlight(el);
    }
  };

  const handleDocumentClick = (event: MouseEvent): void => {
    if (!active || !hostEl) return;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (cancelBtn && path.includes(cancelBtn)) {
      event.preventDefault();
      event.stopPropagation();
      cleanup();
      opts.onCancelled();
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    hostEl.style.pointerEvents = "none";
    const clickedEl = document.elementFromPoint(event.clientX, event.clientY) ?? hoveredEl;
    hostEl.style.pointerEvents = "auto";
    confirmTarget(clickedEl);
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (!active) return;

    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    const onCancelPill = Boolean(cancelBtn && path.includes(cancelBtn));

    if (event.key === "Escape" || (onCancelPill && (event.key === "Enter" || event.key === " "))) {
      event.preventDefault();
      event.stopPropagation();
      cleanup();
      opts.onCancelled();
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      confirmTarget(hoveredEl);
      return;
    }

    const base = hoveredEl ?? document.body;
    let next: Element | null = null;
    if (event.key === "ArrowUp") {
      next = base.parentElement;
    } else if (event.key === "ArrowDown") {
      next = base.firstElementChild;
    } else if (event.key === "ArrowLeft") {
      next = base.previousElementSibling;
    } else if (event.key === "ArrowRight") {
      next = base.nextElementSibling;
    } else {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (next && next !== hostEl) {
      updateHighlight(next);
    }
  };

  return {
    setMaskEmails(next: boolean): void {
      maskEmails = next;
    },

    isActive(): boolean {
      return active;
    },

    start(): void {
      if (active) return;
      active = true;

      const host = document.createElement("div");
      host.setAttribute("data-bugcontext-picker", "true");
      host.style.cssText =
        "all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: auto; cursor: crosshair;";

      const shadow = host.attachShadow({ mode: "closed" });

      const box = document.createElement("div");
      box.style.cssText =
        "display: none; position: fixed; pointer-events: none; border: 3px solid #1D4ED8; background: rgba(29, 78, 216, 0.12); box-sizing: border-box; border-radius: 4px;";

      const chip = document.createElement("div");
      chip.style.cssText =
        "display: none; position: fixed; pointer-events: none; background: #1D4ED8; color: #FFFFFF; font: 600 12px/16px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; padding: 3px 8px; border-radius: 6px; white-space: nowrap; max-width: 280px; overflow: hidden; text-overflow: ellipsis;";

      const pill = document.createElement("button");
      pill.type = "button";
      pill.textContent = "Cancel pick (Esc)";
      pill.setAttribute("aria-label", "Cancel element pick");
      pill.style.cssText =
        "position: fixed; top: 12px; left: 50%; transform: translateX(-50%); min-height: 48px; min-width: 48px; padding: 0 20px; border-radius: 999px; background: #111827; color: #F9FAFB; border: 2px solid #FFFFFF; font: 600 14px/20px system-ui, -apple-system, sans-serif; cursor: pointer; pointer-events: auto; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);";

      shadow.append(box, chip, pill);
      (document.documentElement ?? document.body).appendChild(host);

      hostEl = host;
      highlightBox = box;
      labelChip = chip;
      cancelBtn = pill;

      document.addEventListener("mousemove", handleMouseMove, true);
      document.addEventListener("click", handleDocumentClick, true);
      document.addEventListener("keydown", handleKeyDown, true);
    },

    cancel(): void {
      if (!active) return;
      cleanup();
      opts.onCancelled();
    },

    async hideForCapture(): Promise<void> {
      if (hostEl) {
        hostEl.style.visibility = "hidden";
      }
      await nextAnimationFrame();
      await nextAnimationFrame();
    },

    restoreAfterCapture(): void {
      if (hostEl) {
        hostEl.style.visibility = "visible";
      }
    },
  };
}
