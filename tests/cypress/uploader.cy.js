describe("FileUploader integration", () => {
  it("uploads an arbitrary file type and shows a friendly completion message", () => {
    cy.visit("/");
    cy.contains("h1", "Dash file uploader example").should("be.visible");
    cy.get("#uploader")
      .should("have.class", "sample-app-uploader")
      .and("have.css", "--mantine-primary-color-filled", "#8b5cf6");
    cy.get(".dash-file-uploader__dropzone")
      .should("be.visible")
      .and("contain", "Drag and drop files here")
      .and("contain", "Any file type")
      .and("contain", "Up to 3");
    cy.get(".dash-file-uploader__upload-icon svg").should("be.visible");

    cy.get('input[type="file"]').first().selectFile(
      {
        contents: Cypress.Buffer.from([0, 1, 2, 255]),
        fileName: "cypress-upload.bin",
        mimeType: "application/octet-stream"
      },
      { force: true }
    );

    cy.get('[data-testid="upload-file-row"]')
      .should("contain", "cypress-upload.bin")
      .and("be.visible");
    cy.contains("h3", "Queue (1)").should("be.visible");
    cy.get('[data-testid="upload-file-row"] .dash-file-uploader__file-icon svg')
      .should("be.visible");
    cy.contains("button", "Upload 1 file").click();

    cy.get('[data-testid="upload-result"]', { timeout: 30000 })
      .should("have.text", "1 file uploaded successfully.");
    cy.contains("button", "Clear completed").click();
    cy.get('[data-testid="upload-file-row"]').should("not.exist");
  });

  it("shows transfer progress while a large file chunk is uploading", () => {
    cy.intercept("POST", "**/chunks", (request) => {
      request.continue((response) => response.setDelay(1000));
    }).as("uploadChunk");
    cy.visit("/");
    const largeFile = Cypress.Buffer.alloc(8 * 1024 * 1024, "x");

    cy.get('input[type="file"]').first().selectFile(
      {
        contents: largeFile,
        fileName: "large-progress.bin",
        mimeType: "application/octet-stream"
      },
      { force: true }
    );
    cy.contains("button", "Upload 1 file").click();

    cy.get('[data-testid="upload-progress"]')
      .should("be.visible")
      .should(($progress) => {
        expect(Number($progress.val())).to.be.greaterThan(0);
      });
    cy.get('[data-testid="upload-progress-status"]')
      .should("contain", "Uploading large-progress.bin");
    cy.get('[data-testid="upload-progress"]')
      .should("have.css", "accent-color", "rgb(139, 92, 246)");
    cy.get("#uploader").then(($uploader) => {
      $uploader[0].style.setProperty("--bs-primary", "#0d6efd");
    });
    cy.get('[data-testid="upload-progress"]')
      .should("have.css", "accent-color", "rgb(13, 110, 253)");
    cy.wait("@uploadChunk");
    cy.get('[data-testid="upload-progress-status"]').should("have.text", "Upload complete");
    cy.get('[data-testid="upload-file-progress"]').should("have.value", 100);
  });

  it("shows an inline retry for a temporary chunk failure", () => {
    let attempts = 0;
    cy.intercept("POST", "**/chunks", (request) => {
      attempts += 1;
      if (attempts === 1) {
        request.reply({
          statusCode: 503,
          body: {
            code: "TEMPORARY_FAILURE",
            message: "Temporary network issue. Try again.",
            retryable: true
          }
        });
      } else {
        request.continue();
      }
    }).as("uploadChunk");
    cy.visit("/");
    cy.get('input[type="file"]').first().selectFile(
      {
        contents: Cypress.Buffer.from([1, 2, 3]),
        fileName: "retryable.bin",
        mimeType: "application/octet-stream"
      },
      { force: true }
    );
    cy.contains("button", "Upload 1 file").click();

    cy.wait("@uploadChunk");
    cy.get('[data-testid="upload-file-row"]')
      .should("contain", "Upload failed")
      .and("contain", "Temporary network issue. Try again.");
    cy.get('button[aria-label="Retry retryable.bin"]').click();
    cy.wait("@uploadChunk");
    cy.get('[data-testid="upload-file-row"]')
      .should("contain", "Complete")
      .and("contain", "retryable.bin");
  });

  it("shows queue capacity and permits removing a file to make room", () => {
    cy.visit("/");
    cy.get('input[type="file"]').first().selectFile(
      [
        { contents: Cypress.Buffer.from("one"), fileName: "one.bin" },
        { contents: Cypress.Buffer.from("two"), fileName: "two.bin" },
        { contents: Cypress.Buffer.from("three"), fileName: "three.bin" }
      ],
      { force: true }
    );

    cy.contains("Maximum of 3 files reached. Remove an existing file to add another.")
      .should("be.visible");
    cy.get('[data-testid="upload-file-row"]').should("have.length", 3);
    cy.get('button[aria-label="Remove one.bin"]').click();
    cy.contains("Maximum of 3 files reached. Remove an existing file to add another.")
      .should("not.exist");
  });

  it("renders queue rows with host dark-mode colors", () => {
    cy.visit("/");
    cy.get('input[type="file"]').first().selectFile(
      { contents: Cypress.Buffer.from("dark"), fileName: "dark-mode.bin" },
      { force: true }
    );
    cy.get("body").invoke("attr", "data-bs-theme", "dark");
    cy.get('[data-testid="upload-file-row"]')
      .should("have.css", "background-color", "rgb(27, 37, 53)")
      .and("have.css", "color", "rgb(232, 237, 245)");
  });

  it("cancels the active server batch from its file row", () => {
    let chunkUploadStarted = false;
    cy.intercept("POST", "**/chunks", (request) => {
      chunkUploadStarted = true;
      request.reply({
        delay: 5000,
        statusCode: 200,
        body: { receivedSize: 8 * 1024 * 1024 }
      });
    }).as("uploadChunk");
    cy.intercept("POST", "**/cancel").as("cancelUpload");
    cy.visit("/");
    cy.get('input[type="file"]').first().selectFile(
      {
        contents: Cypress.Buffer.alloc(8 * 1024 * 1024, "x"),
        fileName: "cancel-me.bin",
        mimeType: "application/octet-stream"
      },
      { force: true }
    );
    cy.contains("button", "Upload 1 file").click();

    cy.get('button[aria-label="Cancel upload batch for cancel-me.bin"]', {
      timeout: 10000
    }).should("be.visible");
    cy.wrap(null).should(() => {
      expect(chunkUploadStarted).to.be.true;
    });
    cy.get('button[aria-label="Cancel upload batch for cancel-me.bin"]').click();
    cy.wait("@cancelUpload")
      .its("response.statusCode")
      .should("eq", 200);
    cy.get('[data-testid="upload-file-row"]')
      .should("contain", "Cancelled")
      .and("contain", "Retry");
  });
});
