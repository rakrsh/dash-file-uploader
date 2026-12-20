"""Reusable Dash apps for manual and automated uploader integration testing."""

import tempfile
import uuid
from pathlib import Path
from typing import Any, Literal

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

UIFramework = Literal["plain", "dbc", "dmc", "ddk"]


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


def _layout_for_framework(
    framework: UIFramework,
    children: list[Any],
) -> Any:
    title = "Dash file uploader example"
    if framework == "plain":
        return html.Div([html.H1(title), *children])
    if framework == "dbc":
        import dash_bootstrap_components as dbc

        return dbc.Container(
            [
                dbc.Row(dbc.Col(html.H1(title), width=12), className="mb-3"),
                dbc.Row(
                    dbc.Col(dbc.Card(dbc.CardBody(children)), width=12),
                ),
            ],
            fluid=True,
            className="py-4",
        )
    if framework == "dmc":
        import dash_mantine_components as dmc

        return dmc.MantineProvider(
            theme={"primaryColor": "violet"},
            children=dmc.Container(
                [
                    dmc.Title(title, order=1, mb="md"),
                    dmc.Paper(children=children, p="md", withBorder=True),
                ],
                size="lg",
            ),
        )
    if framework == "ddk":
        import dash_design_kit as ddk

        return ddk.App(
            [
                ddk.Header(ddk.Title(title)),
                ddk.Page(
                    ddk.Card(
                        [
                            ddk.CardHeader(title="Upload files"),
                            html.Div(children),
                        ],
                    ),
                ),
            ],
        )
    raise ValueError(f"Unsupported UI framework: {framework}")


def create_sample_app(
    *,
    storage_root: Path | None = None,
    show_callback: bool = False,
    ui_framework: UIFramework = "plain",
    multiple_uploaders: bool = False,
) -> Dash:
    """Create a sample app using a plain, DBC, DMC, or DDK layout."""
    if ui_framework not in {"plain", "dbc", "dmc", "ddk"}:
        raise ValueError(f"Unsupported UI framework: {ui_framework}")

    root = storage_root or (
        Path(tempfile.gettempdir()) / "dash-file-uploader-examples" / uuid.uuid4().hex
    )
    external_stylesheets = None
    if ui_framework == "dbc":
        import dash_bootstrap_components as dbc

        external_stylesheets = [dbc.themes.BOOTSTRAP]

    app = Dash(__name__, external_stylesheets=external_stylesheets)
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

    primary_uploader = FileUploader(
        id="uploader",
        className="sample-app-uploader",
        style={"--mantine-primary-color-filled": "#8b5cf6"},
        maxFileSize=GIB,
        maxFiles=3,
    )
    children: list[Any]
    if multiple_uploaders:
        children = [
            html.Section(
                [
                    html.H2("General files"),
                    primary_uploader,
                ],
            ),
            html.Section(
                [
                    html.H2("Images"),
                    FileUploader(
                        id="images-uploader",
                        className="sample-app-uploader",
                        acceptedFileTypes=["image/*"],
                        maxFileSize=25 * MIB,
                        maxFiles=5,
                    ),
                ],
            ),
        ]
    else:
        children = [primary_uploader]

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

    app.layout = _layout_for_framework(ui_framework, children)
    return app
