import type { Result } from "@/contracts";
import { unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";

export const MULTI_MIME_CLIPBOARD = true;

export interface ClipboardLike {
  write?: (items: ClipboardItem[]) => Promise<void>;
  writeText: (text: string) => Promise<void>;
}

export interface CopyPromptInput {
  readonly markdown: string;
  readonly screenshotPngBlob?: Blob | undefined;
  readonly multiMimeEnabled?: boolean | undefined;
  readonly clipboard?: ClipboardLike | undefined;
  readonly createClipboardItem?: ((data: Record<string, Blob>) => ClipboardItem) | undefined;
}

export interface CopyPromptResult {
  readonly mode: "multi-mime" | "text-only";
}

export interface ExportZipInput {
  readonly promptMarkdown: string;
  readonly bundleJson: string;
  readonly screenshotBlob?: Blob | undefined;
  readonly screenshotMimeType?: "image/png" | "image/webp" | undefined;
  readonly playwrightSpec?: string | undefined;
  readonly enablePlaywrightExport?: boolean | undefined;
  readonly filename: string;
  readonly triggerDownload?: ((blob: Blob, filename: string) => void) | undefined;
}

function getDefaultClipboard(): ClipboardLike | undefined {
  if (typeof navigator === "undefined" || !navigator.clipboard) {
    return undefined;
  }
  return navigator.clipboard;
}

function isFocusOrPermissionError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return true;
  }
  const msg = unknownToErrorMessage(error).toLowerCase();
  return msg.includes("not focused") || msg.includes("permission") || msg.includes("notallowed");
}

export async function copyPromptToClipboard(
  input: CopyPromptInput,
): Promise<Result<CopyPromptResult, BugContextError>> {
  const clipboard = input.clipboard ?? getDefaultClipboard();
  if (!clipboard) {
    return err(
      new BugContextError({
        code: "CLIPBOARD_REJECTED",
        context: "adapter",
        message: "Clipboard API is unavailable in this context.",
      }),
    );
  }

  const allowMultiMime = input.multiMimeEnabled ?? MULTI_MIME_CLIPBOARD;
  const itemFactory =
    input.createClipboardItem ??
    (typeof ClipboardItem !== "undefined"
      ? (d: Record<string, Blob>) => new ClipboardItem(d)
      : undefined);

  if (
    allowMultiMime &&
    input.screenshotPngBlob &&
    input.screenshotPngBlob.type === "image/png" &&
    typeof clipboard.write === "function" &&
    itemFactory
  ) {
    try {
      const item = itemFactory({
        "text/plain": new Blob([input.markdown], { type: "text/plain" }),
        "image/png": input.screenshotPngBlob,
      });
      await clipboard.write([item]);
      return ok({ mode: "multi-mime" });
    } catch (error) {
      if (isFocusOrPermissionError(error)) {
        return err(
          new BugContextError({
            code: "CLIPBOARD_REJECTED",
            context: "adapter",
            message: `Clipboard write rejected: ${unknownToErrorMessage(error)}`,
          }),
        );
      }
      // Multi-MIME unsupported by platform/target: fall through to text-only writeText
    }
  }

  try {
    await clipboard.writeText(input.markdown);
    return ok({ mode: "text-only" });
  } catch (error) {
    return err(
      new BugContextError({
        code: "CLIPBOARD_REJECTED",
        context: "adapter",
        message: `Clipboard write failed: ${unknownToErrorMessage(error)}`,
      }),
    );
  }
}

async function toClipboardImageBlob(imageBlob: Blob): Promise<Blob> {
  if (imageBlob.type === "image/png") {
    return imageBlob;
  }
  if (!imageBlob.type) {
    return new Blob([await imageBlob.arrayBuffer()], { type: "image/png" });
  }
  if (typeof createImageBitmap === "function" && typeof OffscreenCanvas !== "undefined") {
    const bitmap = await createImageBitmap(imageBlob);
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0);
        return await canvas.convertToBlob({ type: "image/png" });
      }
    } finally {
      bitmap.close();
    }
  }
  return imageBlob;
}

export async function copyImageToClipboard(
  imageBlob: Blob,
  clipboard: ClipboardLike | undefined = getDefaultClipboard(),
  createClipboardItem:
    | ((data: Record<string, Blob>) => ClipboardItem)
    | undefined = typeof ClipboardItem !== "undefined" ? (d) => new ClipboardItem(d) : undefined,
): Promise<Result<void, BugContextError>> {
  if (!clipboard || typeof clipboard.write !== "function" || !createClipboardItem) {
    return err(
      new BugContextError({
        code: "CLIPBOARD_REJECTED",
        context: "adapter",
        message: "Image clipboard write is unavailable.",
      }),
    );
  }
  try {
    const normalized = await toClipboardImageBlob(imageBlob);
    const mimeType = normalized.type || "image/png";
    const item = createClipboardItem({ [mimeType]: normalized });
    await clipboard.write([item]);
    return ok(undefined);
  } catch (error) {
    return err(
      new BugContextError({
        code: "CLIPBOARD_REJECTED",
        context: "adapter",
        message: `Failed to copy image: ${unknownToErrorMessage(error)}`,
      }),
    );
  }
}

export async function copyTextToClipboard(
  text: string,
  clipboard: ClipboardLike | undefined = getDefaultClipboard(),
): Promise<Result<void, BugContextError>> {
  if (!clipboard) {
    return err(
      new BugContextError({
        code: "CLIPBOARD_REJECTED",
        context: "adapter",
        message: "Clipboard API is unavailable in this context.",
      }),
    );
  }
  try {
    await clipboard.writeText(text);
    return ok(undefined);
  } catch (error) {
    return err(
      new BugContextError({
        code: "CLIPBOARD_REJECTED",
        context: "adapter",
        message: `Clipboard write failed: ${unknownToErrorMessage(error)}`,
      }),
    );
  }
}

function defaultTriggerDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
}

export async function exportBugZip(
  input: ExportZipInput,
): Promise<Result<{ readonly bytes: number }, BugContextError>> {
  try {
    const { zipSync, strToU8 } = await import("fflate");
    const entries: Record<string, Uint8Array> = {
      "bug-prompt.md": strToU8(input.promptMarkdown),
      "bug-bundle.json": strToU8(input.bundleJson),
    };

    if (input.screenshotBlob) {
      const ext = input.screenshotMimeType === "image/webp" ? "webp" : "png";
      const imgBytes = new Uint8Array(await input.screenshotBlob.arrayBuffer());
      entries[`annotated-screenshot.${ext}`] = imgBytes;
    }

    if (input.enablePlaywrightExport === true && input.playwrightSpec) {
      entries["repro.spec.ts"] = strToU8(input.playwrightSpec);
    }

    const zipped = zipSync(entries, { level: 6 });
    const zipBlob = new Blob([new Uint8Array(zipped)], { type: "application/zip" });
    const download = input.triggerDownload ?? defaultTriggerDownload;
    download(zipBlob, input.filename);

    return ok({ bytes: zipBlob.size });
  } catch (error) {
    return err(
      new BugContextError({
        code: "EXPORT_FAILED",
        context: "adapter",
        message: `Export .zip failed: ${unknownToErrorMessage(error)}`,
      }),
    );
  }
}
