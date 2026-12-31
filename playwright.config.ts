import { defineConfig, devices } from "@playwright/test";

/** Set PLAYWRIGHT_CHROMIUM to use a browser that’s already installed. */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM || undefined;
const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, launchOptions: { executablePath } };
const phone = { ...desktop, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const demoURL = "http://localhost:3101";
const liveURL = "http://localhost:3102";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "demo-phone", testMatch: /demo\.spec/, use: { ...phone, baseURL: demoURL } },
    { name: "demo-desktop", testMatch: /demo(-trust)?\.spec/, use: { ...desktop, baseURL: demoURL } },
    { name: "live", testMatch: /(live|journeys)\.spec/, use: { ...desktop, baseURL: liveURL } },
  ],
  webServer: [
    { command: "node_modules/.bin/next start -p 3101", url: `${demoURL}/api/health`, env: { SPENDABLE_MODE: "demo", APP_ORIGIN: demoURL }, reuseExistingServer: false, timeout: 60_000 },
    { command: "node_modules/.bin/tsx scripts/local-stack.ts --start --port 3102", url: `${liveURL}/api/health`, reuseExistingServer: false, timeout: 120_000, gracefulShutdown: { signal: "SIGTERM", timeout: 8_000 } },
  ],
});
