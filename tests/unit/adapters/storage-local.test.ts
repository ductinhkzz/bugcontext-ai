import { describe, expect, test } from "bun:test";
import {
  createSettingsStorageAdapter,
  SETTINGS_STORAGE_KEY,
  type LocalStorageAreaLike,
} from "@/adapters/storage-local";
import { DEFAULT_EXTENSION_SETTINGS } from "@/contracts";

function makeMemoryLocalArea(initial: Record<string, unknown> = {}): LocalStorageAreaLike {
  const store = { ...initial };
  return {
    async get(keys) {
      if (typeof keys === "string") {
        return keys in store ? { [keys]: store[keys] } : {};
      }
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (k in store) out[k] = store[k];
      }
      return out;
    },
    async set(items) {
      Object.assign(store, items);
    },
  };
}

describe("SettingsStorageAdapter", () => {
  test("returns defaults when storage is empty and persists partial updates", async () => {
    const area = makeMemoryLocalArea();
    const adapter = createSettingsStorageAdapter(area);

    const initial = await adapter.loadSettings();
    expect(initial.ok).toBe(true);
    if (initial.ok) {
      expect(initial.value).toEqual(DEFAULT_EXTENSION_SETTINGS);
    }

    const updated = await adapter.saveSettings({ theme: "dark", stepLimit: 50 });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.value.theme).toBe("dark");
      expect(updated.value.stepLimit).toBe(50);
    }

    const stored = await area.get(SETTINGS_STORAGE_KEY);
    expect(stored[SETTINGS_STORAGE_KEY]).toBeDefined();
  });

  test("rejects non-settings keys and resets corrupt data", async () => {
    const area = makeMemoryLocalArea({ [SETTINGS_STORAGE_KEY]: { stepLimit: 9999 } });
    const adapter = createSettingsStorageAdapter(area);

    const corrupt = await adapter.loadSettings();
    expect(corrupt.ok).toBe(false);
    if (!corrupt.ok) {
      expect(corrupt.error.code).toBe("STORAGE_CORRUPT");
    }

    const rejected = await adapter.writeRawKey("session:1", { foo: "bar" });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe("STORAGE_CORRUPT");
    }
  });
});
