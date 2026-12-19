import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("uploads a text file and reports completed metadata", async ({ page }) => {
  const filePath = path.join(os.tmpdir(), "dash-file-uploader-ui-test.txt");
  fs.writeFileSync(filePath, "hello uploader");

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Upload test" })).toBeVisible();

  const sessionCreated = page.waitForResponse(
    (response) =>
      response.url().includes("/_dash_file_uploader/sessions") &&
      response.request().method() === "POST" &&
      response.status() === 201
  );
  const finalized = page.waitForResponse(
    (response) =>
      response.url().includes("/finalize") &&
      response.request().method() === "POST" &&
      response.status() === 200
  );

  const input = page.locator("input[type=file]").first();
  await input.setInputFiles(filePath);
  await page.getByRole("button", { name: "Upload 1 file" }).click();

  await sessionCreated;
  await finalized;
  await expect(page.getByText("dash-file-uploader-ui-test.txt", { exact: true })).toBeVisible();
});

test("restores a selected file after reload", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "IndexedDB reload smoke is currently Chromium-only");
  const filePath = path.join(os.tmpdir(), "dash-file-uploader-reload-test.txt");
  fs.writeFileSync(filePath, "reload me");

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Upload test" })).toBeVisible();
  await page.locator("input[type=file]").first().setInputFiles(filePath);
  await expect(page.getByText("dash-file-uploader-reload-test.txt")).toBeVisible();

  await page.reload();
  await expect(page.getByText("dash-file-uploader-reload-test.txt")).toBeVisible({
    timeout: 20_000
  });
});
