from pathlib import Path

import pytest
from dash import Dash

from examples.sample_apps import create_sample_app


@pytest.mark.parametrize("show_callback", [False, True])
def test_sample_apps_serve_and_create_upload_sessions(
    tmp_path: Path,
    show_callback: bool,
) -> None:
    app = create_sample_app(storage_root=tmp_path, show_callback=show_callback)
    assert isinstance(app, Dash)
    client = app.server.test_client()

    page = client.get("/")
    assert page.status_code == 200
    layout = client.get("/_dash-layout")
    assert layout.status_code == 200
    assert b"Dash file uploader example" in layout.data

    session = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "sample.txt", "size": 6, "mediaType": "text/plain"}]},
    )
    assert session.status_code == 201
    assert session.get_json()["files"][0]["filename"] == "sample.txt"
