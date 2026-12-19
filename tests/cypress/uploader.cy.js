describe("FileUploader integration", () => {
  it("uploads an arbitrary file type and shows a friendly completion message", () => {
    cy.visit("/");
    cy.contains("h1", "Dash file uploader example").should("be.visible");

    cy.get('input[type="file"]').first().selectFile(
      {
        contents: Cypress.Buffer.from([0, 1, 2, 255]),
        fileName: "cypress-upload.bin",
        mimeType: "application/octet-stream"
      },
      { force: true }
    );

    cy.contains("cypress-upload.bin").should("be.visible");
    cy.contains("button", "Upload 1 file").click();

    cy.get('[data-testid="upload-result"]', { timeout: 30000 })
      .should("have.text", "1 file uploaded successfully.");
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
    cy.wait("@uploadChunk");
    cy.get('[data-testid="upload-progress-status"]').should("have.text", "Upload complete");
  });
});
