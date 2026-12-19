import { defineConfig } from "cypress";

export default defineConfig({
  allowCypressEnv: false,
  e2e: {
    baseUrl: "http://127.0.0.1:8051",
    specPattern: "tests/cypress/**/*.cy.js",
    supportFile: false
  },
  video: false
});
