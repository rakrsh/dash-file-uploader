"""Reusable Dash apps for manual and automated uploader integration testing."""

import json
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
                max_file_size_bytes=MIB,
                max_request_size_bytes=256 * 1024,
                max_batch_size_bytes=3 * MIB,
            ),
        ),
    )
    children = [
        html.H1("Dash file uploader example"),
        FileUploader(
            id="uploader",
            maxFileSize=MIB,
            maxFiles=3,
            acceptedFileTypes=[".txt", ".csv", ".pdf"],
        ),
    ]
    if show_callback:
        children.append(html.Pre(id="upload-result", **{"data-testid": "upload-result"}))
        app.callback(
            Output("upload-result", "children"),
            Input("uploader", "completedFiles"),
        )(lambda files: json.dumps(files or [], sort_keys=True))

    app.layout = html.Div(children)
    return app
