# Changelog

## 0.1.0b1

### Added

- App-scoped Dash uploader configuration and server-registered upload routes.
- SQLite-backed upload sessions and server-generated staging/final storage keys.
- Chunk transfer, offset retry, idempotent duplicate handling, SHA-256 integrity checks, cancellation, expiry, and cleanup.
- Stable upload error and callback contracts.
- Uppy Dashboard browser component with chunked same-origin transfer.
- Authorized completed-file reference resolution.
- Local shared-volume deployment documentation.

### Known limitations

- Browser reload recovery depends on IndexedDB availability and a user-confirmed Uppy restore.
- Load/performance benchmarks are not yet completed for the full policy limits.
- The first supported profile is a shared local filesystem plus SQLite; it is not an object-storage or dedicated-tus profile.
