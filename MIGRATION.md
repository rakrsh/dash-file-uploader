# Migration guide

`dash-file-uploader` is a clean API and does not promise behavioral compatibility
with `fohrloop/dash-uploader` or `dash-uploader-uppy5`.

## From `fohrloop/dash-uploader`

1. Replace module-global `configure_upload` setup with `configure_uploader(app, UploaderConfig(...))`.
2. Replace browser/client-derived filenames and upload IDs with opaque server session and file IDs.
3. Replace callback paths or `UploadStatus` values with `completedFiles` plus `resolve_completed_file`.
4. Move file-storage quotas and deletion policy into the host application.
5. Re-authorize session creation and every transfer/finalize/cancel/resolve operation through the host app.

## Server and deployment changes

- The upload root and SQLite database are explicit configuration values.
- Untrusted filenames are metadata and are never storage path components.
- Browser restrictions are hints only; server limits remain authoritative.
- Same-origin CSRF protection is required for cookie-authenticated applications.
- The predecessor's custom overwrite and direct filename behavior is intentionally not preserved.
