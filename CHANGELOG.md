# Changelog

## 0.1.0

### Added

- App-scoped Dash uploader configuration and server-registered upload routes.
- SQLite-backed upload sessions and server-generated staging/final storage keys.
- Chunk transfer, offset retry, idempotent duplicate handling, SHA-256 integrity checks, cancellation, expiry, and cleanup.
- Stable upload error and callback contracts.
- Uppy Dashboard browser component with chunked same-origin transfer.
- Authorized completed-file reference resolution.
- Local shared-volume deployment documentation.

### Known limitations

- The browser reload guarantee requires re-selecting the file and is not yet backed by browser-side session persistence.
- Browser E2E coverage and load/performance benchmarks are not yet completed.
- The first supported profile is a shared local filesystem plus SQLite; it is not an object-storage or dedicated-tus profile.
