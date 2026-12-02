import { z } from "zod";
export { DEFAULT_EXTENSION_SETTINGS } from "./constants";

export const ThemePreferenceSchema = z.enum(["system", "light", "dark"]);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

export const ExtensionSettingsSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  theme: ThemePreferenceSchema.default("system"),
  stepLimit: z.number().int().min(10).max(100).default(30),
  tokenBudget: z.number().int().min(500).max(8000).default(2000),
  maskEmails: z.boolean().default(true),
  includeScreenshotDefault: z.boolean().default(true),
  clearAfterExport: z.boolean().default(false),
  onboardingDismissed: z.boolean().default(false),
  enablePlaywrightExport: z.boolean().default(false),
  includeFrameworkContext: z.boolean().default(true),
});
export type ExtensionSettings = z.infer<typeof ExtensionSettingsSchema>;
