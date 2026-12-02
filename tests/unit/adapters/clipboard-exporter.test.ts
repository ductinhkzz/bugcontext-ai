import { describe, expect, test } from "bun:test";
import { unzipSync, strFromU8 } from "fflate";
import {
  copyImageToClipboard,
  copyPromptToClipboard,
  copyTextToClipboard,
  exportBugZip,
} from "@/adapters/clipboard-exporter";

describe("clipboardExporter", () => {
  test("falls back to writeText when multi-MIME ClipboardItem throws TypeError", async () => {
    const writtenText: string[] = [];
    const res = await copyPromptToClipboard({
      markdown: "# Bug Report",
      screenshotPngBlob: new Blob(["png"], { type: "image/png" }),
      multiMimeEnabled: true,
      createClipboardItem: (d) => d as unknown as ClipboardItem,
      clipboard: {
        write: async () => {
          throw new TypeError("image/png + text/plain unsupported");
        },
        writeText: async (txt) => {
          writtenText.push(txt);
        },
      },
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.mode).toBe("text-only");
    }
    expect(writtenText).toEqual(["# Bug Report"]);
  });

  test("returns CLIPBOARD_REJECTED on NotAllowedError", async () => {
    const res = await copyPromptToClipboard({
      markdown: "# Bug Report",
      clipboard: {
        writeText: async () => {
          throw new DOMException("Document is not focused", "NotAllowedError");
        },
      },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("CLIPBOARD_REJECTED");
    }
  });

  test("exports valid zip archive containing prompt, bundle json, and screenshot", async () => {
    let exportedBlob: Blob | null = null;
    let exportedName = "";

    const res = await exportBugZip({
      promptMarkdown: "# Prompt",
      bundleJson: '{"schemaVersion":1}',
      screenshotBlob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      screenshotMimeType: "image/png",
      filename: "bugcontext-20261202-120000.zip",
      triggerDownload: (blob, filename) => {
        exportedBlob = blob;
        exportedName = filename;
      },
    });

    expect(res.ok).toBe(true);
    expect(exportedName).toBe("bugcontext-20261202-120000.zip");
    expect(exportedBlob).not.toBeNull();
    if (exportedBlob) {
      const files = unzipSync(new Uint8Array(await (exportedBlob as Blob).arrayBuffer()));
      expect(strFromU8(files["bug-prompt.md"] ?? new Uint8Array())).toBe("# Prompt");
      expect(strFromU8(files["bug-bundle.json"] ?? new Uint8Array())).toBe('{"schemaVersion":1}');
      expect(files["annotated-screenshot.png"]).toEqual(new Uint8Array([1, 2, 3]));
    }
  });

  test("copyImageToClipboard matches ClipboardItem MIME key to blob type", async () => {
    const capturedKeys: string[][] = [];
    const webpBlob = new Blob(["webp-data"], { type: "image/webp" });
    const pngBlob = new Blob(["png-data"], { type: "image/png" });

    for (const blob of [pngBlob, webpBlob]) {
      const res = await copyImageToClipboard(
        blob,
        {
          write: async () => {},
          writeText: async () => {},
        },
        (data) => {
          capturedKeys.push(Object.keys(data));
          return data as unknown as ClipboardItem;
        },
      );
      expect(res.ok).toBe(true);
    }

    expect(capturedKeys).toEqual([["image/png"], ["image/webp"]]);
  });

  test("copyTextToClipboard writes text and surfaces CLIPBOARD_REJECTED on failure", async () => {
    const written: string[] = [];
    const okRes = await copyTextToClipboard("test('repro', () => {})", {
      writeText: async (t) => {
        written.push(t);
      },
    });
    expect(okRes.ok).toBe(true);
    expect(written).toEqual(["test('repro', () => {})"]);

    const failRes = await copyTextToClipboard("abc", {
      writeText: async () => {
        throw new DOMException("Not focused", "NotAllowedError");
      },
    });
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) expect(failRes.error.code).toBe("CLIPBOARD_REJECTED");
  });

  test("exportBugZip includes repro.spec.ts only when enablePlaywrightExport is true", async () => {
    let zipDisabled: Blob | null = null;
    await exportBugZip({
      promptMarkdown: "# P",
      bundleJson: "{}",
      filename: "a.zip",
      playwrightSpec: "test('x', () => {})",
      enablePlaywrightExport: false,
      triggerDownload: (b) => {
        zipDisabled = b;
      },
    });
    const filesDisabled = unzipSync(new Uint8Array(await zipDisabled!.arrayBuffer()));
    expect(filesDisabled["repro.spec.ts"]).toBeUndefined();

    let zipEnabled: Blob | null = null;
    await exportBugZip({
      promptMarkdown: "# P",
      bundleJson: "{}",
      filename: "b.zip",
      playwrightSpec: "test('x', () => {})",
      enablePlaywrightExport: true,
      triggerDownload: (b) => {
        zipEnabled = b;
      },
    });
    const filesEnabled = unzipSync(new Uint8Array(await zipEnabled!.arrayBuffer()));
    expect(strFromU8(filesEnabled["repro.spec.ts"] ?? new Uint8Array())).toBe(
      "test('x', () => {})",
    );
  });
});
