import { useCallback, useEffect, useMemo, useState } from "react";
import { createSettingsStorageAdapter } from "@/adapters/storage-local";
import type { ExtensionSettings } from "@/contracts";
import { DEFAULT_EXTENSION_SETTINGS } from "@/contracts/constants";

export interface UseSettingsResult {
  readonly settings: ExtensionSettings;
  readonly loaded: boolean;
  readonly updateSettings: (patch: Partial<ExtensionSettings>) => Promise<void>;
}

function applyDocumentTheme(theme: ExtensionSettings["theme"]): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", theme);
  }
}

export function useSettings(): UseSettingsResult {
  const adapter = useMemo(() => createSettingsStorageAdapter(), []);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_EXTENSION_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void adapter.loadSettings().then((res) => {
      if (!active) return;
      const next = res.ok ? res.value : DEFAULT_EXTENSION_SETTINGS;
      setSettings(next);
      applyDocumentTheme(next.theme);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [adapter]);

  const updateSettings = useCallback(
    async (patch: Partial<ExtensionSettings>): Promise<void> => {
      setSettings((prev) => {
        const optimistic = { ...prev, ...patch };
        applyDocumentTheme(optimistic.theme);
        return optimistic;
      });
      const res = await adapter.saveSettings(patch);
      if (res.ok) {
        setSettings(res.value);
        applyDocumentTheme(res.value.theme);
      }
    },
    [adapter],
  );

  return { settings, loaded, updateSettings };
}
