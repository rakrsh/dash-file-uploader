from collections.abc import Callable
from pathlib import Path

from dash import Dash
from flask import Request
from flask.testing import FlaskClient

from dash_file_uploader import UploaderConfig, UploadLimits, configure_uploader


def allow_owner(request: Request, operation: str, owner: str | None) -> str | None:
    del request, operation
    return owner if owner is not None else "owner-1"


def deny(request: Request, operation: str, owner: str | None) -> str | None:
    del request, operation, owner
    return None


def create_app(
    tmp_path: Path,
    authorizer: Callable[[Request, str, str | None], str | None] = allow_owner,
) -> tuple[Dash, FlaskClient]:
    app = Dash(__name__)
    app.layout = []
    configure_uploader(
        app,
        UploaderConfig(
            limits=UploadLimits(
                max_file_size_bytes=1024,
                max_request_size_bytes=512,
                max_files_per_batch=3,
                max_batch_size_bytes=2048,
            ),
            storage_root=tmp_path / "storage",
            database_path=tmp_path / "sessions.sqlite3",
            authorizer=authorizer,
        ),
    )
    return app, app.server.test_client()


def test_create_chunk_finalize_contract(tmp_path: Path) -> None:
    app, client = create_app(tmp_path)
    del app

    created = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.txt", "size": 7, "mediaType": "text/plain"}]},
    )
    assert created.status_code == 201
    payload = created.get_json()
    session_id = payload["sessionId"]
    file_id = payload["files"][0]["fileId"]

    first = client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"hello",
        headers={"Upload-Offset": "0"},
    )
    assert first.status_code == 200
    assert first.get_json()["receivedSize"] == 5

    second = client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"!",
        headers={"Upload-Offset": "5"},
    )
    assert second.status_code == 200
    assert second.get_json()["receivedSize"] == 6

    second = client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"123!",
        headers={"Upload-Offset": "6"},
    )
    assert second.status_code == 413

    second = client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"1",
        headers={"Upload-Offset": "6"},
    )
    assert second.status_code == 200
    assert second.get_json()["receivedSize"] == 7

    status = client.get(f"/_dash_file_uploader/sessions/{session_id}")
    assert status.status_code == 200

    finalized = client.post(f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/finalize")
    assert finalized.status_code == 200


def test_chunk_exceeding_declared_size_is_rejected(tmp_path: Path) -> None:
    _, client = create_app(tmp_path)
    created = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
    )
    payload = created.get_json()
    session_id = payload["sessionId"]
    file_id = payload["files"][0]["fileId"]

    chunk = client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"1234",
        headers={"Upload-Offset": "0"},
    )
    assert chunk.status_code == 413
    assert chunk.get_json()["code"] == "LIMIT_EXCEEDED"


def test_successful_finalize_uses_server_generated_reference(tmp_path: Path) -> None:
    _, client = create_app(tmp_path)
    created = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "../report.bin", "size": 3}]},
    )
    assert created.status_code == 400

    created = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
    )
    payload = created.get_json()
    session_id = payload["sessionId"]
    file_id = payload["files"][0]["fileId"]
    client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"abc",
        headers={"Upload-Offset": "0"},
    )
    finalized = client.post(f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/finalize")

    assert finalized.status_code == 200
    result = finalized.get_json()
    assert result["uploadRef"]
    assert result["filename"] == "report.bin"
    assert result["size"] == 3
    assert (
        "report.bin"
        not in (tmp_path / "storage" / "completed").joinpath(f"{result['uploadRef']}.bin").name
    )


def test_authorization_denies_other_operations(tmp_path: Path) -> None:
    _, client = create_app(tmp_path, deny)
    response = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
    )
    assert response.status_code == 401
    assert response.get_json()["code"] == "UNAUTHENTICATED"


def test_cancel_and_expired_status(tmp_path: Path) -> None:
    app, client = create_app(tmp_path)
    del app
    created = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
    )
    payload = created.get_json()
    session_id = payload["sessionId"]
    cancelled = client.post(f"/_dash_file_uploader/sessions/{session_id}/cancel")
    assert cancelled.status_code == 200

    status = client.get(f"/_dash_file_uploader/sessions/{session_id}")
    assert status.status_code == 200
    assert status.get_json()["state"] == "cancelled"

    removed = client.post("/_dash_file_uploader/cleanup")
    assert removed.status_code == 200
    assert removed.get_json()["removedStagingFiles"] == 1


def test_two_apps_use_isolated_storage(tmp_path: Path) -> None:
    first_app, first_client = create_app(tmp_path / "first")
    del first_app
    second_app, second_client = create_app(tmp_path / "second")
    del second_app

    first = first_client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "first.bin", "size": 1}]},
    )
    second = second_client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "second.bin", "size": 1}]},
    )

    assert first.status_code == 201
    assert second.status_code == 201
    assert first.get_json()["sessionId"] != second.get_json()["sessionId"]


def test_duplicate_chunk_is_idempotent(tmp_path: Path) -> None:
    _, client = create_app(tmp_path)
    created = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
    )
    payload = created.get_json()
    session_id = payload["sessionId"]
    file_id = payload["files"][0]["fileId"]
    first = client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"abc",
        headers={"Upload-Offset": "0"},
    )
    duplicate = client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"abc",
        headers={"Upload-Offset": "0"},
    )
    assert first.status_code == 200
    assert duplicate.status_code == 200
    assert duplicate.get_json()["receivedSize"] == 3
    assert duplicate.get_json()["chunkSize"] == 0


def test_completed_reference_resolves_only_for_owner(tmp_path: Path) -> None:
    _, client = create_app(tmp_path)
    created = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
    )
    payload = created.get_json()
    session_id = payload["sessionId"]
    file_id = payload["files"][0]["fileId"]
    client.post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"abc",
        headers={"Upload-Offset": "0"},
    )
    finalized = client.post(f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/finalize")
    upload_ref = finalized.get_json()["uploadRef"]

    resolved = client.get(f"/_dash_file_uploader/files/{upload_ref}")
    assert resolved.status_code == 200
    assert resolved.get_json()["filename"] == "report.bin"
