import { defineConfig } from "@playwright/test";

const supabaseUrl = process.env.E2E_SUPABASE_URL ?? "";
const publishableKey = process.env.E2E_SUPABASE_PUBLISHABLE_KEY ?? "";

if (supabaseUrl && supabaseUrl !== "https://127.0.0.1:8443") {
  throw new Error("E2E refuses to start unless Supabase is the local https proxy");
}

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  globalSetup: "./tests/e2e/global-setup.cjs",
  globalTeardown: "./tests/e2e/global-teardown.cjs",
  use: {
    baseURL: "http://127.0.0.1:3100",
    channel: process.env.PLAYWRIGHT_CHANNEL === "chromium" ? undefined : "chrome",
    launchOptions: {
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    },
  },
  webServer: publishableKey
    ? {
        command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
        url: "http://127.0.0.1:3100/login",
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          E2E_DIST_DIR: ".next-e2e",
          NODE_EXTRA_CA_CERTS:
            process.env.NODE_EXTRA_CA_CERTS || "/usr/local/share/shiftmesh-dev/local.crt",
          NEXT_PUBLIC_APP_NAME: "ShiftMesh Auth",
          NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
        },
      }
    : undefined,
});
