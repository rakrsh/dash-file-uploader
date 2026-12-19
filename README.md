# dash-file-uploader

A secure file-upload component for Plotly Dash.

## First-release local storage profile

The implemented profile stores authoritative session metadata in SQLite and
uploaded data on a configured shared filesystem or volume. It is suitable for
one or more application workers that share the same storage and database.
Application instances may not share in-process state only; SQLite and the
storage root must be shared by every worker.

Configuration is app-scoped:

```python
from pathlib import Path

from dash import Dash
from flask import Request

from dash_file_uploader import UploaderConfig, configure_uploader


def authorize(request: Request, operation: str, owner: str | None) -> str | None:
    principal = request.headers.get("X-User-ID")
    if principal is None:
        return None
    if owner is not None and principal != owner:
        return None
    return principal


app = Dash(__name__)
app.layout = []
configure_uploader(
    app,
    UploaderConfig(
        storage_root=Path("/srv/dash-uploads"),
        database_path=Path("/srv/dash-uploads/sessions.sqlite3"),
        authorizer=authorize,
    ),
)
```

The authorizer is mandatory for production use. It is invoked for session
creation and every status, transfer, finalize, cancel, and cleanup operation.
The returned identifier is the server's opaque owner reference. The package
does not infer identity from a cookie, header, session ID, filename, upload ID,
or completion reference.

### HTTP contract

The default route prefix is `/_dash_file_uploader`.

- `POST /sessions` creates an upload session.
- `GET /sessions/<session_id>` reads authorized session status.
- `POST /sessions/<session_id>/files/<file_id>/chunks` appends binary data.
- `POST /sessions/<session_id>/files/<file_id>/finalize` publishes a completed file.
- `POST /sessions/<session_id>/cancel` cancels a session.
- `POST /cleanup` removes expired staging data.
- `GET /files/<upload_ref>` resolves a completed reference for its authorized owner.

Creation is JSON:

```json
{
  "files": [
    {"filename": "report.pdf", "size": 42, "mediaType": "application/pdf"}
  ]
}
```

Chunk requests require `Upload-Offset` and `Content-Length`. The offset must
equal the server-observed received size. Do not send a chunk larger than the
configured 64 MiB first-release request limit. Finalization requires the staged
size to equal the declared size.

All routes return stable JSON error fields:

```json
{"code": "INVALID_REQUEST", "message": "The upload request is invalid.", "retryable": false}
```

### Deployment requirements

- The storage root and SQLite database must be writable by every worker.
- Run the database and staging area on storage supported by your deployment;
  do not assume SQLite over an unsupported network filesystem.
- Expose the API only through the host application's same-origin routing.
- Apply the host application's CSRF protection to cookie-authenticated requests.
- Configure reverse proxies for at least a 64 MiB request body.
- Run `cleanup_expired_uploads(app)` periodically or through a worker.
- Completed files are retained under `storage_root/completed`; deleting a
  completed object or session is the host application's responsibility.
- The original filename is metadata only and is never used as a storage path.

The Uppy Dashboard component sends 64 MiB or smaller chunks to the session API
and keeps progress in the browser. `uploadEvents` reports accepted, completed,
failed, and cancelled transitions. `completedFiles` contains only
server-confirmed references.

## Dash component

```python
from dash import Dash
import dash_file_uploader

app = Dash(__name__)
app.layout = dash_file_uploader.FileUploader(
    id="uploader",
    maxFileSize=1024 * 1024 * 1024,
    maxFiles=10,
    acceptedFileTypes=[".pdf", "image/*"],
)
```

`uploadEvents` and `completedFiles` are Dash callback properties. Use
`resolve_completed_file(app, upload_ref, principal)` before performing
application-specific work with a completed upload.

## Foundation API

The approved first-release limits are available through `UploadLimits`. An
application may lower the limits, but cannot raise them above the policy
baseline.

The `UploadEvent` and `CompletedFile` values describe the callback payload
contract. Completion references are opaque identifiers, not credentials.

## Development

Requires Python 3.11–3.14 and `uv`:

```powershell
uv sync --locked --group dev
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest
uv build

Frontend unit tests and build:

```powershell
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Browser UI tests:

```powershell
pnpm exec playwright install chromium
pnpm test:ui
```

Documentation:

```powershell
uv sync --locked --group dev --group docs
pnpm docs:build:single
```
```

See [the blueprint](blueprint/README.md) for the architecture, security
requirements, remaining transport/deployment decisions, and implementation
roadmap. Upload protocol and deployment-specific storage/auth integrations are
intentionally not implemented until the required decisions are finalized.
