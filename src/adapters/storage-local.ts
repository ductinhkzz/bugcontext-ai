import type { ExtensionSettings, Result } from "@/contracts";
import { DEFAULT_EXTENSION_SETTINGS, unknownToErrorMessage } from "@/contracts/constants";
import { BugContextError, err, ok } from "@/contracts/runtime-errors";
import { parseExtensionSettings } from "@/contracts/runtime-validators";

export const SETTINGS_STORAGE_KEY = "bugcontext:settings:v1";

export interface LocalStorageAreaLike {
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
}

export interface SettingsStorageAdapter {
  loadSettings: () => Promise<Result<ExtensionSettings, BugContextError>>;
  saveSettings: (
    patch: Partial<ExtensionSettings>,
  ) => Promise<Result<ExtensionSettings, BugContextError>>;
  writeRawKey: (key: string, value: unknown) => Promise<Result<void, BugContextError>>;
}

function getDefaultLocalArea(): LocalStorageAreaLike {
  return chrome.storage.local;
}

function storageCorrupt(
  message: string,
  causeDetail?: string,
  recoverable = true,
): BugContextError {
  return new BugContextError({
    code: "STORAGE_CORRUPT",
    context: "adapter",
    message,
    recoverable,
    ...(causeDetail !== undefined ? { causeDetail } : {}),
  });
}

export async function loadExtensionSettings(
  storageArea: LocalStorageAreaLike = getDefaultLocalArea(),
): Promise<Result<ExtensionSettings, BugContextError>> {
  try {
    const data = await storageArea.get(SETTINGS_STORAGE_KEY);
    const raw = data[SETTINGS_STORAGE_KEY];
    if (raw === undefined) {
      return ok(DEFAULT_EXTENSION_SETTINGS);
    }
    const parsed = parseExtensionSettings(raw);
    if (!parsed.ok) {
      await storageArea.set({ [SETTINGS_STORAGE_KEY]: DEFAULT_EXTENSION_SETTINGS });
      return err(storageCorrupt("Corrupt settings reset.", parsed.message));
    }
    return ok(parsed.data);
  } catch (error) {
    return err(storageCorrupt(`Load settings: ${unknownToErrorMessage(error)}`));
  }
}

export function createSettingsStorageAdapter(
  storageArea: LocalStorageAreaLike = getDefaultLocalArea(),
): SettingsStorageAdapter {
  const loadSettings = () => loadExtensionSettings(storageArea);

  const saveSettings = async (
    patch: Partial<ExtensionSettings>,
  ): Promise<Result<ExtensionSettings, BugContextError>> => {
    try {
      const currentRes = await loadSettings();
      const base = currentRes.ok ? currentRes.value : DEFAULT_EXTENSION_SETTINGS;
      const merged = parseExtensionSettings({
        ...base,
        ...patch,
        schemaVersion: 1,
      });
      if (!merged.ok) {
        return err(storageCorrupt("Invalid settings.", merged.message));
      }
      await storageArea.set({ [SETTINGS_STORAGE_KEY]: merged.data });
      return ok(merged.data);
    } catch (error) {
      return err(storageCorrupt(`Save settings: ${unknownToErrorMessage(error)}`));
    }
  };

  const writeRawKey = async (
    key: string,
    value: unknown,
  ): Promise<Result<void, BugContextError>> => {
    if (key !== SETTINGS_STORAGE_KEY) {
      return err(storageCorrupt(`Invalid key "${key}".`, undefined, false));
    }
    const parsed = parseExtensionSettings(value);
    if (!parsed.ok) {
      return err(storageCorrupt("Invalid settings.", parsed.message));
    }
    await storageArea.set({ [SETTINGS_STORAGE_KEY]: parsed.data });
    return ok(undefined);
  };

  return {
    loadSettings,
    saveSettings,
    writeRawKey,
  };
}
