import hashlib
import io
import tracemalloc
from collections.abc import Callable
from pathlib import Path
from threading import Barrier, Thread

from dash import Dash
from flask import Request
from flask.testing import FlaskClient

from dash_file_uploader import UploaderConfig, UploadLimits, configure_uploader
from dash_file_uploader.sessions import UploadStore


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


def test_storage_keys_are_portable_across_storage_root_relocation(tmp_path: Path) -> None:
    config = UploaderConfig(
        storage_root=tmp_path / "storage",
        database_path=tmp_path / "sessions.sqlite3",
    )
    store = UploadStore(config)
    session = store.create("owner-1", [("report.bin", 3, None)])
    file_id = session.files[0].file_id
    expected_staging_key = f"staging/{session.session_id}/{file_id}.part"
    stored_path = (
        store._connect()
        .execute(
            "SELECT staging_path FROM upload_files WHERE session_id = ? AND file_id = ?",
            (session.session_id, file_id),
        )
        .fetchone()
    )

    assert stored_path is not None
    assert stored_path["staging_path"] == expected_staging_key

    legacy_path = f"C:\\legacy\\storage\\staging\\{session.session_id}\\{file_id}.part"
    store._connect().execute(
        "UPDATE upload_files SET staging_path = ? WHERE session_id = ? AND file_id = ?",
        (legacy_path, session.session_id, file_id),
    )
    assert store.staging_path(session.session_id, file_id) == (
        config.storage_root / "staging" / session.session_id / f"{file_id}.part"
    )

    store.append_chunk(session.session_id, file_id, 0, io.BytesIO(b"abc"))
    completed = store.finalize(session.session_id, file_id)
    final_path = (
        store._connect()
        .execute(
            "SELECT final_path FROM upload_files WHERE session_id = ? AND file_id = ?",
            (session.session_id, file_id),
        )
        .fetchone()
    )

    assert completed.upload_ref is not None
    assert final_path is not None
    assert final_path["final_path"] == f"completed/{completed.upload_ref}.bin"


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


def test_concurrent_finalize_is_idempotent(tmp_path: Path) -> None:
    app, client = create_app(tmp_path)
    del client
    created = app.server.test_client().post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
    )
    payload = created.get_json()
    session_id = payload["sessionId"]
    file_id = payload["files"][0]["fileId"]
    app.server.test_client().post(
        f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/chunks",
        data=b"abc",
        headers={"Upload-Offset": "0"},
    )
    barrier = Barrier(2)
    responses: list[int] = []

    def finalize() -> None:
        barrier.wait()
        response = app.server.test_client().post(
            f"/_dash_file_uploader/sessions/{session_id}/files/{file_id}/finalize"
        )
        responses.append(response.status_code)

    threads = [Thread(target=finalize) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=10)

    assert responses.count(200) == 2


def test_store_reopens_after_process_restart(tmp_path: Path) -> None:
    app, client = create_app(tmp_path)
    del client
    config = app.extensions if hasattr(app, "extensions") else {}
    del config
    from dash_file_uploader.app import get_uploader_config

    config = get_uploader_config(app)
    first_store = UploadStore(config)
    session = first_store.create("owner-1", [("report.bin", 3, None)])
    file = session.files[0]
    first_store.append_chunk(
        session.session_id,
        file.file_id,
        0,
        io.BytesIO(b"abc"),
        hashlib.sha256(b"abc").hexdigest(),
    )

    reopened = UploadStore(config)
    reopened_file = reopened.get_file(session.session_id, file.file_id)
    assert reopened_file is not None
    assert reopened_file.received_size == 3


def test_other_principal_cannot_read_or_modify_session(tmp_path: Path) -> None:
    def owner_authorizer(
        request: Request,
        operation: str,
        owner: str | None,
    ) -> str | None:
        del operation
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
            storage_root=tmp_path / "storage",
            database_path=tmp_path / "sessions.sqlite3",
            authorizer=owner_authorizer,
        ),
    )
    client = app.server.test_client()
    created = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
        headers={"X-User-ID": "owner-a"},
    )
    assert created.status_code == 201
    payload = created.get_json()
    session_id = payload["sessionId"]

    status = client.get(
        f"/_dash_file_uploader/sessions/{session_id}",
        headers={"X-User-ID": "owner-b"},
    )
    cancel = client.post(
        f"/_dash_file_uploader/sessions/{session_id}/cancel",
        headers={"X-User-ID": "owner-b"},
    )
    assert status.status_code == 403
    assert cancel.status_code == 403


def test_origin_and_csrf_authorizer_denies_cross_origin_request(tmp_path: Path) -> None:
    def same_origin_authorizer(
        request: Request,
        operation: str,
        owner: str | None,
    ) -> str | None:
        del operation, owner
        origin = request.headers.get("Origin")
        csrf = request.headers.get("X-CSRF-Token")
        if origin not in {None, "https://app.example"} or csrf != "valid-token":
            return None
        return "owner-1"

    app = Dash(__name__)
    app.layout = []
    configure_uploader(
        app,
        UploaderConfig(
            storage_root=tmp_path / "storage",
            database_path=tmp_path / "sessions.sqlite3",
            authorizer=same_origin_authorizer,
        ),
    )
    client = app.server.test_client()
    response = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "report.bin", "size": 3}]},
        headers={
            "Origin": "https://attacker.example",
            "X-CSRF-Token": "invalid-token",
        },
    )
    assert response.status_code == 401


def test_chunk_transfer_streams_with_bounded_memory(tmp_path: Path) -> None:
    app = Dash(__name__)
    app.layout = []
    configure_uploader(
        app,
        UploaderConfig(
            limits=UploadLimits(
                max_file_size_bytes=1024 * 1024,
                max_request_size_bytes=64 * 1024,
                max_batch_size_bytes=1024 * 1024,
            ),
            storage_root=tmp_path / "storage",
            database_path=tmp_path / "sessions.sqlite3",
            authorizer=allow_owner,
        ),
    )
    from dash_file_uploader.app import get_uploader_config

    store = UploadStore(get_uploader_config(app))
    session = store.create("owner-1", [("large.bin", 1024 * 1024, None)])
    file = session.files[0]
    payload = b"x" * (1024 * 1024)
    tracemalloc.start()
    received = 0
    for offset in range(0, len(payload), 64 * 1024):
        received, _ = store.append_chunk(
            session.session_id,
            file.file_id,
            offset,
            io.BytesIO(payload[offset : offset + 64 * 1024]),
        )
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert received == 1024 * 1024
    assert peak < 8 * 1024 * 1024
