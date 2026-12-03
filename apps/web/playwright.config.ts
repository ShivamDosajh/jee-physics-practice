import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { config as loadEnv } from "dotenv";

loadEnv({ path: path.join(__dirname, ".env.local"), quiet: true });

const repoRoot = path.resolve(__dirname, "../..");
const workerEnv = { ...process.env, LLM_MODE: "mock" } as Record<string, string>;

/**
 * E2E runs in mock mode against local Supabase (`supabase start` + `db reset` + `seed-test-users`).
 * Two web servers: the normal one on :3100, and one with a 20-second time limit on :3101
 * for the time-out test. The worker runs alongside so reports and next sets get built.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://127.0.0.1:3100",
    trace: "off",
  },
  projects: [
    { name: "main", testIgnore: /timeout\.spec\.ts/ },
    { name: "timeout", testMatch: /timeout\.spec\.ts/, use: { baseURL: "http://127.0.0.1:3101" } },
  ],
  webServer: [
    {
      command: "pnpm exec next dev -p 3100",
      url: "http://127.0.0.1:3100",
      reuseExistingServer: true,
      timeout: 180_000,
    },
    {
      command: "pnpm exec next dev -p 3101",
      url: "http://127.0.0.1:3101",
      reuseExistingServer: true,
      timeout: 180_000,
      env: { TIME_LIMIT_MS: "20000", NEXT_DIST_DIR: ".next-timeout" },
    },
    {
      command: "uv run --directory worker python -m worker.main",
      cwd: repoRoot,
      // The worker logs a line on start; Playwright only needs the process alive.
      wait: { stdout: /worker started/ },
      reuseExistingServer: true,
      timeout: 180_000,
      env: workerEnv,
    },
  ],
});
