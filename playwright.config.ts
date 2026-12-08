import { defineConfig } from "@playwright/test";
const exe = process.env.CHROMIUM_PATH || undefined;
const launchOptions = { executablePath: exe, args: ["--no-sandbox"] };
export default defineConfig({
  testDir: "./e2e", timeout: 60_000, retries: 0, reporter: [["list"]],
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:3100", launchOptions, trace: "off" },
  projects: [
    { name: "mobile", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: process.env.BASE_URL ? undefined : { command: "npm run build && npx next start -p 3100", url: "http://localhost:3100", reuseExistingServer: true, timeout: 180_000 },
});
