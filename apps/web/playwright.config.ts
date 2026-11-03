import { defineConfig, devices } from "@playwright/test";

// E2E_PORT points the run at an already running dev server (e.g. `pnpm dev` on 3000)
const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  // The suite runs against one dev server (compiling on demand) and one database; more than two
  // workers at once slows server actions past expect timeouts and makes runs flaky
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec next dev --port ${PORT}`,
    url: `http://localhost:${PORT}/tr`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { BETTER_AUTH_URL: `http://localhost:${PORT}` },
  },
});
