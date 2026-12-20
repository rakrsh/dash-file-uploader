"""Reusable Dash apps for manual and automated uploader integration testing."""

import tempfile
import uuid
from pathlib import Path

from dash import Dash, Input, Output, html
from flask import Request

from dash_file_uploader import (
    FileUploader,
    UploaderConfig,
    UploadLimits,
    configure_uploader,
)

MIB = 1024**2
GIB = 1024**3


def _completion_message(files: list[dict[str, object]] | None) -> str:
    count = len(files or [])
    if count == 0:
        return ""
    noun = "file" if count == 1 else "files"
    return f"{count} {noun} uploaded successfully."


def _authorize(request: Request, operation: str, owner: str | None) -> str | None:
    del request, operation
    principal = "sample-app-user"
    return principal if owner is None or owner == principal else None


def create_sample_app(
    *,
    storage_root: Path | None = None,
    show_callback: bool = False,
) -> Dash:
    """Create an isolated example app with an optional callback output."""
    root = storage_root or (
        Path(tempfile.gettempdir()) / "dash-file-uploader-examples" / uuid.uuid4().hex
    )
    app = Dash(__name__)
    configure_uploader(
        app,
        UploaderConfig(
            storage_root=root,
            database_path=root / "sessions.sqlite3",
            authorizer=_authorize,
            limits=UploadLimits(
                max_file_size_bytes=GIB,
                max_request_size_bytes=64 * MIB,
                max_batch_size_bytes=3 * GIB,
            ),
        ),
    )
    children = [
        html.H1("Dash file uploader example"),
        FileUploader(
            id="uploader",
            className="sample-app-uploader",
            style={"--mantine-primary-color-filled": "#8b5cf6"},
            maxFileSize=GIB,
            maxFiles=3,
        ),
    ]
    if show_callback:
        children.append(
            html.Div(
                id="upload-result",
                role="status",
                **{"aria-live": "polite", "data-testid": "upload-result"},
            )
        )
        app.callback(
            Output("upload-result", "children"),
            Input("uploader", "completedFiles"),
        )(_completion_message)

    app.layout = html.Div(children)
    return app
