# dash-file-uploader

A secure file-upload component for Plotly Dash.

![Illustrative preview of the uploader dropzone, queued files, upload progress, and completed state. This is a conceptual illustration, not a screenshot.](docs/_static/uploader-preview.svg)

## How uploads work

![Upload lifecycle from file selection through server authorization, chunk transfer, verification, and confirmed Dash callback references.](docs/_static/upload-flow.svg)

## First-release local storage profile

The implemented profile stores authoritative session metadata in SQLite and
uploaded data under a configured local storage root. It supports Windows and
Linux hosts, and single-host container deployments with a persistent writable
volume. Multiple workers on one host may share the same local storage root and
SQLite database. Network filesystems and multi-host replicas are not currently
supported by this profile.

![Implemented single-host architecture for browser, Dash and Flask, SQLite, and persistent file storage.](docs/_static/architecture.svg)

Configuration is app-scoped:

```python
import os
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
storage_root = Path(os.environ["DASH_FILE_UPLOADER_STORAGE_ROOT"])
configure_uploader(
    app,
    UploaderConfig(
        storage_root=storage_root,
        database_path=storage_root / "sessions.sqlite3",
        authorizer=authorize,
    ),
)
```

Set ``DASH_FILE_UPLOADER_STORAGE_ROOT`` to an absolute, writable path on the
host or to the mounted volume path inside a container. Do not rely on the
default temporary directory for production data.

The authorizer is mandatory for production use. It is invoked for session
creation and every status, transfer, finalize, cancel, and cleanup operation.
The returned identifier is the server's opaque owner reference. The package
does not infer identity from a cookie or header; the authorizer must read
identity from the host application's trusted authentication context. Session
IDs, filenames, upload IDs, and completion references are never identities.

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

The browser component sends 64 MiB or smaller chunks to the session API and
keeps progress in the browser. `uploadEvents` reports accepted, completed,
failed, and cancelled transitions. `completedFiles` contains only
server-confirmed references.

## Dash component

After configuring the app-scoped API and authorizer as shown above, add the
component to the layout:

```python
from dash import Dash
import dash_file_uploader

app = Dash(__name__)
app.layout = dash_file_uploader.FileUploader(
    id="uploader",
    maxFileSize=1024 * 1024 * 1024,
    maxFiles=10,
)
```

The picker accepts any file type by default. Set `acceptedFileTypes` only for
an optional browser-side filter; it is not server-side content validation.

### DMC, DBC, and Dash Enterprise Design Kit

The uploader can be nested in DMC and DBC layouts or a Dash Enterprise Design
Kit app without installing those libraries as uploader dependencies. It
supports standard Dash `className` and `style` props. Bootstrap theme variables
and Mantine theme variables are used when available; custom Dash Enterprise
Design Kit themes can style the `className` or override the
`--dash-file-uploader-*` CSS variables through `style` or an app stylesheet.
See the [framework integration examples](docs/guide.rst#ui-framework-compatibility).

`uploadEvents` and `completedFiles` are Dash callback properties. Use
`resolve_completed_file(app, upload_ref, principal)` before performing
application-specific work with a completed upload.

## Upload limits

The default server policy allows files up to **5 GiB**, chunks/request bodies
up to **64 MiB**, up to **10 files** and **10 GiB total** per batch, and up to
**10 GiB of staged data per user**. At most **3 concurrent transfers per user**
are allowed. Staging sessions expire after 24 hours idle and have a 7-day
maximum lifetime. Applications can lower these values with `UploadLimits`;
they cannot raise the approved defaults. Configure the reverse proxy to accept
at least a 64 MiB request body. Browser component limits are only UI feedback;
the server-side policy is authoritative.

## Sample apps and browser tests

Run `uv run python -m examples.basic_app` for a basic upload app or
`uv run python -m examples.callback_app` to see a friendly completion status
from a Dash callback. The callback sample does not display raw upload metadata.
The sample apps allow files up to 1 GiB and use a fixed development identity
and temporary storage; they are not production authentication configuration.

Install frontend dependencies with `pnpm install --frozen-lockfile`, then run
`pnpm test:cypress` for Cypress-based browser integration tests. The Cypress
suite starts the callback sample app automatically.

## Foundation API

The approved first-release limits are available through `UploadLimits`. An
application may lower the limits, but cannot raise them above the policy
baseline.

The `UploadEvent` and `CompletedFile` values describe the callback payload
contract. Completion references are opaque identifiers, not credentials.

## Development

The library supports Python 3.10–3.15. Full Python quality checks run on
Python 3.11–3.15; documentation and example integration jobs run on Python
3.12. Use Python 3.11 or newer for the development commands below. A Python
3.10 runtime-only environment can be created with `uv sync --locked --no-dev`.

```powershell
uv sync --locked --group dev
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest
uv build
```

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
pnpm test:cypress
```

Documentation:

```powershell
uv sync --locked --group dev --group docs
pnpm docs:build:single
```

See [the blueprint](blueprint/README.md) for the architecture, security
requirements, and implementation roadmap. The HTTP upload protocol and
single-host local-filesystem/SQLite profile are implemented;
deployment-specific identity, CSRF, proxy, storage, and cleanup configuration
remain the host application's responsibility.
