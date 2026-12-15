import { defineConfig } from "@playwright/test";

/** Set E2E_PORT when 3461 is already in use. */
const PORT = process.env.E2E_PORT ?? "3461";

/**
 * Smoke and accessibility runs against a production build of their own. It is
 * built with an API address that cannot exist (`.invalid`, RFC 2606), and
 * e2e/fixtures.ts answers or blocks every request, so nothing here can ever
 * reach the hosted API. Uses the Chrome that is already installed.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: "chrome",
    locale: "en-NG",
    timezoneId: "Africa/Lagos",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    env: { NEXT_DIST_DIR: ".next-e2e", NEXT_PUBLIC_API_BASE_URL: "https://api.paysplit.invalid/api/v1", NEXT_PUBLIC_IMAGE_ORIGIN: "" },
    url: `http://localhost:${PORT}/login`,
    timeout: 900_000,
    reuseExistingServer: false,
  },
});
