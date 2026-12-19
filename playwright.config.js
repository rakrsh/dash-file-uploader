import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/ui",
  timeout: 30_000,
  use: {
    baseURL: "http://127.0.0.1:8051",
    headless: true
  },
  webServer: {
    command: "uv run python tests/ui_app.py",
    url: "http://127.0.0.1:8051",
    reuseExistingServer: false,
    timeout: 60_000
  }
});
