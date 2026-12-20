from pathlib import Path
from tempfile import gettempdir
from uuid import uuid4

from dash import Dash, html
from flask import Request

from dash_file_uploader import FileUploader, UploaderConfig, configure_uploader


def authorize(request: Request, operation: str, owner: str | None) -> str | None:
    del request, operation
    return owner if owner is not None else "ui-test-owner"


app = Dash(__name__)
root = Path(gettempdir()) / "dash-file-uploader-ui" / uuid4().hex
configure_uploader(
    app,
    UploaderConfig(
        storage_root=root,
        database_path=root / "sessions.sqlite3",
        authorizer=authorize,
    ),
)
app.layout = html.Div(
    [
        html.H1("Upload test"),
        FileUploader(
            id="uploader",
            className="integration-themed-uploader",
            style={"--dash-file-uploader-accent": "#8b5cf6"},
            maxFileSize=1024 * 1024,
            maxFiles=3,
            acceptedFileTypes=[".txt"],
        ),
    ],
    **{"data-bs-theme": "light"},
)

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8051, debug=False)
