describe("FileUploader integration", () => {
  it("uploads a file and publishes server-confirmed metadata to Dash", () => {
    cy.visit("/");
    cy.contains("h1", "Dash file uploader example").should("be.visible");

    cy.get('input[type="file"]').first().selectFile(
      {
        contents: Cypress.Buffer.from("hello uploader"),
        fileName: "cypress-upload.txt",
        mimeType: "text/plain"
      },
      { force: true }
    );

    cy.contains("cypress-upload.txt").should("be.visible");
    cy.contains("button", "Upload 1 file").click();

    cy.get('[data-testid="upload-result"]', { timeout: 30000 })
      .should("contain", "cypress-upload.txt")
      .and("contain", "uploadRef");
  });

  it("prevents selecting files above the configured browser limit", () => {
    cy.visit("/");
    const oversizedFile = Cypress.Buffer.alloc(1024 * 1024 + 1, "x");

    cy.get('input[type="file"]').first().selectFile(
      {
        contents: oversizedFile,
        fileName: "too-large.txt",
        mimeType: "text/plain"
      },
      { force: true }
    );

    cy.get(".uppy-Dashboard-Item").should("not.exist");
  });
});
