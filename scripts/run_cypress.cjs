const { execFileSync, spawn } = require("node:child_process");
const net = require("node:net");
const cypress = require("cypress");

const baseUrl = "http://127.0.0.1:8051";

function assertPortIsAvailable() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(8051, "127.0.0.1", () => {
      probe.close((error) => (error ? reject(error) : resolve()));
    });
  });
}

async function waitForApp(server) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Sample Dash app exited with code ${server.exitCode}`);
    }
    try {
      const response = await fetch(`${baseUrl}/_dash-layout`);
      if (response.ok) {
        const layout = await response.text();
        if (layout.includes("Dash file uploader example")) {
          await new Promise((resolve) => setTimeout(resolve, 300));
          if (server.exitCode !== null) {
            throw new Error(`Sample Dash app exited with code ${server.exitCode}`);
          }
          return;
        }
      }
    } catch {
      // The server may not have bound its port yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Sample Dash app did not become ready at ${baseUrl}`);
}

async function main() {
  await assertPortIsAvailable();
  const python = execFileSync(
    "uv",
    ["run", "python", "-c", "import sys; print(sys.executable)"],
    { encoding: "utf8" }
  ).trim();
  const server = spawn(python, ["-m", "examples.callback_app"], {
    stdio: "inherit",
    windowsHide: true
  });

  try {
    await waitForApp(server);
    const result = await cypress.run({ configFile: "cypress.config.js" });
    if (result.status === "failed" || result.totalFailed > 0) {
      process.exitCode = 1;
    }
  } finally {
    server.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
