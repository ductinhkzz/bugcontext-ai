import { defineConfig } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e-helpers";

const executablePath = resolveChromiumExecutable();

export default defineConfig({
  testDir: process.env["BUGCONTEXT_GENERATED_SPEC_DIR"] ?? ".",
  testMatch: ["**/repro.spec.ts"],
  timeout: 20_000,
  expect: {
    timeout: 5_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    headless: true,
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
});
