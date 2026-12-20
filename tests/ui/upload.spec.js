import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("uploads a text file and reports completed metadata", async ({ page }) => {
  const filePath = path.join(os.tmpdir(), "dash-file-uploader-ui-test.txt");
  fs.writeFileSync(filePath, "hello uploader");

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Upload test" })).toBeVisible();
  const dropzone = page.getByRole("button", { name: /Drag and drop files here/ });
  await expect(dropzone).toBeVisible();
  await expect(dropzone).toContainText(".txt");
  await expect(dropzone).toContainText("1.0 MiB");
  await expect(dropzone.locator("svg")).toBeVisible();
  await dropzone.dispatchEvent("dragenter");
  await expect(dropzone).toHaveClass(/dash-file-uploader__dropzone--active/);
  await dropzone.dispatchEvent("dragleave");
  await expect(dropzone).not.toHaveClass(/dash-file-uploader__dropzone--active/);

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
  await expect(
    page.getByTestId("upload-file-row").getByText("dash-file-uploader-ui-test.txt", { exact: true })
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Queue (1)" })).toBeVisible();
  await page.getByRole("button", { name: "Clear completed" }).click();
  await expect(page.getByTestId("upload-file-row")).toHaveCount(0);
});

test("restores a selected file after reload", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "IndexedDB reload smoke is currently Chromium-only");
  const filePath = path.join(os.tmpdir(), "dash-file-uploader-reload-test.txt");
  fs.writeFileSync(filePath, "reload me");

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Upload test" })).toBeVisible();
  await page.locator("input[type=file]").first().setInputFiles(filePath);
  await expect(
    page.getByTestId("upload-file-row").getByText("dash-file-uploader-reload-test.txt")
  ).toBeVisible();

  await page.reload();
  await expect(
    page.getByTestId("upload-file-row").getByText("dash-file-uploader-reload-test.txt")
  ).toBeVisible({ timeout: 20_000 });
});

test("shows inline type validation without adding a rejected file", async ({ page }) => {
  await page.goto("/");
  await page.locator("input[type=file]").first().setInputFiles({
    name: "unsupported.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([0, 1, 2])
  });

  const row = page.getByTestId("upload-file-row").filter({ hasText: "unsupported.bin" });
  await expect(row).toContainText("Invalid file type");
  await expect(row).toContainText("This file type is not accepted.");
  await expect(page.getByRole("button", { name: "Upload 1 file" })).toHaveCount(0);
});

test("shows an inline error when a file exceeds maxFileSize", async ({ page }) => {
  await page.goto("/");
  await page.locator("input[type=file]").first().setInputFiles({
    name: "over-limit.txt",
    mimeType: "text/plain",
    buffer: Buffer.alloc(1024 * 1024 + 1)
  });

  const row = page.getByTestId("upload-file-row").filter({ hasText: "over-limit.txt" });
  await expect(row).toContainText("File too large");
  await expect(row).toContainText("File exceeds the 1.0 MiB limit.");
});

test("shows duplicate and max-files validation, and allows making room", async ({ page }) => {
  await page.goto("/");
  const duplicateFileName = `dash-file-uploader-duplicate-${process.pid}.txt`;
  const duplicatePath = path.join(os.tmpdir(), duplicateFileName);
  fs.writeFileSync(duplicatePath, "same file");
  const input = page.locator("input[type=file]").first();
  await input.setInputFiles(duplicatePath);
  await input.setInputFiles(duplicatePath);

  await expect(
    page.getByTestId("upload-file-row").filter({ hasText: duplicateFileName })
  ).toHaveCount(2);
  await expect(page.getByText("Duplicate", { exact: true })).toBeVisible();
  const removeDuplicateButtons = page.getByRole("button", {
    name: `Remove ${duplicateFileName}`
  });
  await removeDuplicateButtons.last().click();
  await removeDuplicateButtons.click();

  await page.locator("input[type=file]").first().setInputFiles([
    { name: "one.txt", mimeType: "text/plain", buffer: Buffer.from("1") },
    { name: "two.txt", mimeType: "text/plain", buffer: Buffer.from("2") },
    { name: "three.txt", mimeType: "text/plain", buffer: Buffer.from("3") }
  ]);
  await expect(page.getByText("Maximum of 3 files reached.", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Remove one.txt" }).click();
  await expect(page.getByText("Maximum of 3 files reached.", { exact: false })).toHaveCount(0);
});
