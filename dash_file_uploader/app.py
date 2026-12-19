"""Dash-app-scoped uploader configuration and HTTP API."""

from __future__ import annotations

import logging
from typing import Any

from dash import Dash
from flask import jsonify, request

from dash_file_uploader.config import UploaderConfig
from dash_file_uploader.contracts import CompletedFile
from dash_file_uploader.sessions import UploadStore

_CONFIG_ATTRIBUTE = "_dash_file_uploader_config"
_STORE_ATTRIBUTE = "_dash_file_uploader_store"
LOGGER = logging.getLogger("dash_file_uploader")


def _error(code: str, message: str, status: int, retryable: bool = False) -> tuple[Any, int]:
    LOGGER.warning(
        "upload_rejected",
        extra={
            "upload_error_code": code,
            "upload_http_status": status,
            "upload_retryable": retryable,
        },
    )
    return (
        jsonify(
            code=code,
            message=message,
            retryable=retryable,
        ),
        status,
    )


def _lookup_error(code: str) -> tuple[Any, int]:
    mapping = {
        "NOT_FOUND": ("NOT_FOUND", "The upload session or file was not found.", 404),
        "INVALID_REQUEST": ("INVALID_REQUEST", "The upload request is invalid.", 400),
        "INVALID_STATE": ("INVALID_STATE", "The upload is not in a valid state.", 409),
        "LIMIT_EXCEEDED": ("LIMIT_EXCEEDED", "The upload limit was exceeded.", 413),
        "UPLOAD_EXPIRED": ("UPLOAD_EXPIRED", "The upload session has expired.", 410),
        "UPLOAD_CANCELLED": ("UPLOAD_CANCELLED", "The upload session was cancelled.", 409),
        "INTEGRITY_FAILED": ("INTEGRITY_FAILED", "The uploaded file could not be verified.", 422),
    }
    error_code, message, status = mapping.get(
        code,
        ("INTERNAL_ERROR", "The upload could not be completed.", 500),
    )
    return _error(error_code, message, status, error_code == "STORAGE_UNAVAILABLE")


def configure_uploader(
    app: Dash,
    config: UploaderConfig | None = None,
) -> UploaderConfig:
    """Attach immutable configuration and register the upload HTTP API."""
    if _CONFIG_ATTRIBUTE in vars(app):
        raise ValueError("This Dash app already has uploader configuration")

    configured = config if config is not None else UploaderConfig()
    setattr(app, _CONFIG_ATTRIBUTE, configured)

    store = UploadStore(configured)
    setattr(app, _STORE_ATTRIBUTE, store)
    _register_routes(app, configured, store)
    return configured


def get_uploader_config(app: Dash) -> UploaderConfig:
    """Return configuration previously attached to this Dash app."""
    configured = vars(app).get(_CONFIG_ATTRIBUTE)
    if not isinstance(configured, UploaderConfig):
        raise LookupError("Uploader configuration has not been set up for this Dash app")
    return configured


def _get_store(app: Dash) -> UploadStore:
    store = vars(app).get(_STORE_ATTRIBUTE)
    if not isinstance(store, UploadStore):
        raise LookupError("Uploader configuration has not been set up for this Dash app")
    return store


def cleanup_expired_uploads(app: Dash) -> int:
    """Remove expired staging data and mark abandoned sessions expired."""
    return _get_store(app).cleanup_expired()


def resolve_completed_file(
    app: Dash,
    upload_ref: str,
    principal: str,
) -> CompletedFile | None:
    """Resolve a server-confirmed reference only for its authorized owner."""
    resolved = _get_store(app).resolve_completed(upload_ref)
    if resolved is None or resolved.owner != principal:
        return None
    return CompletedFile(
        upload_ref=resolved.upload_ref,
        batch_id=resolved.batch_id,
        filename=resolved.filename,
        size=resolved.size,
        media_type=resolved.media_type,
    )


def _valid_filename(filename: object) -> bool:
    if not isinstance(filename, str) or not filename or len(filename) > 256:
        return False
    if any(ord(char) < 32 for char in filename):
        return False
    if "/" in filename or "\\" in filename or filename in {".", ".."}:
        return False
    return True


def _register_routes(app: Dash, config: UploaderConfig, store: UploadStore) -> None:
    prefix = config.route_prefix

    def authorize(operation: str, owner: str | None) -> str | None:
        if config.authorizer is None:
            return None
        return config.authorizer(request, operation, owner)

    def create_session() -> tuple[Any, int]:
        owner = authorize("create", None)
        if owner is None:
            return _error("UNAUTHENTICATED", "Authentication is required.", 401)

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return _error("INVALID_REQUEST", "A JSON object is required.", 400)
        raw_files = payload.get("files")
        if not isinstance(raw_files, list) or not raw_files:
            return _error("INVALID_REQUEST", "At least one file is required.", 400)
        if len(raw_files) > config.limits.max_files_per_batch:
            return _error("LIMIT_EXCEEDED", "Too many files in the batch.", 413)

        files: list[tuple[str, int, str | None]] = []
        batch_size = 0
        for raw_file in raw_files:
            if not isinstance(raw_file, dict):
                return _error("INVALID_REQUEST", "Each file must be an object.", 400)
            filename = raw_file.get("filename")
            size = raw_file.get("size")
            media_type = raw_file.get("mediaType")
            if not isinstance(filename, str) or not _valid_filename(filename):
                return _error("INVALID_REQUEST", "The filename is invalid.", 400)
            safe_filename = filename
            if isinstance(size, bool) or not isinstance(size, int) or size < 0:
                return _error("INVALID_REQUEST", "The file size is invalid.", 400)
            if size > config.limits.max_file_size_bytes:
                return _error("LIMIT_EXCEEDED", "The file exceeds the configured limit.", 413)
            if media_type is not None and (
                not isinstance(media_type, str) or len(media_type) > 256
            ):
                return _error("INVALID_REQUEST", "The media type is invalid.", 400)
            batch_size += size
            if batch_size > config.limits.max_batch_size_bytes:
                return _error("LIMIT_EXCEEDED", "The batch exceeds the configured limit.", 413)
            files.append((safe_filename, size, media_type))

        try:
            session = store.create(owner, files)
        except LookupError as error:
            return _lookup_error(str(error))
        LOGGER.info(
            "upload_session_created",
            extra={"upload_session_id": session.session_id},
        )
        return (
            jsonify(
                sessionId=session.session_id,
                batchId=session.batch_id,
                files=[
                    {
                        "fileId": file.file_id,
                        "filename": file.filename,
                        "size": file.size,
                        "mediaType": file.media_type,
                        "status": "accepted",
                    }
                    for file in session.files
                ],
            ),
            201,
        )

    def get_status(session_id: str) -> tuple[Any, int]:
        session = store.get(session_id)
        if session is None:
            return _error("NOT_FOUND", "The upload session was not found.", 404)
        principal = authorize("status", session.owner)
        if principal != session.owner:
            return _error("FORBIDDEN", "The upload operation is not allowed.", 403)
        return (
            jsonify(
                sessionId=session.session_id,
                batchId=session.batch_id,
                state=session.state,
                expiresAt=session.expires_at,
                files=[
                    {
                        "fileId": file.file_id,
                        "filename": file.filename,
                        "size": file.size,
                        "receivedSize": file.received_size,
                        "mediaType": file.media_type,
                        "status": file.state,
                        "uploadRef": file.upload_ref,
                    }
                    for file in session.files
                ],
            ),
            200,
        )

    def append_chunk(session_id: str, file_id: str) -> tuple[Any, int]:
        session = store.get(session_id)
        if session is None:
            return _error("NOT_FOUND", "The upload session was not found.", 404)
        principal = authorize("transfer", session.owner)
        if principal != session.owner:
            return _error("FORBIDDEN", "The upload operation is not allowed.", 403)

        file = store.get_file(session_id, file_id)
        if file is None:
            return _error("NOT_FOUND", "The upload file was not found.", 404)

        raw_offset = request.headers.get("Upload-Offset")
        if raw_offset is None:
            return _error("INVALID_REQUEST", "Upload-Offset is required.", 400)
        try:
            offset = int(raw_offset)
        except ValueError:
            return _error("INVALID_REQUEST", "Upload-Offset must be an integer.", 400)
        if offset < 0:
            return _error("INVALID_REQUEST", "Upload-Offset cannot be negative.", 400)

        content_length = request.content_length
        if content_length is None:
            return _error("INVALID_REQUEST", "Content-Length is required.", 411)
        if content_length > config.limits.max_request_size_bytes:
            return _error("LIMIT_EXCEEDED", "The chunk exceeds the configured limit.", 413)
        if offset + content_length > file.size:
            return _error("LIMIT_EXCEEDED", "The chunk would exceed the file size.", 413)

        sha256 = request.headers.get("X-Upload-SHA256")
        if sha256 is not None:
            if len(sha256) != 64 or any(char not in "0123456789abcdefABCDEF" for char in sha256):
                return _error("INVALID_REQUEST", "X-Upload-SHA256 is invalid.", 400)

        try:
            received, copied = store.append_chunk(
                session_id,
                file_id,
                offset,
                request.stream,
                sha256,
            )
        except LookupError as error:
            return _lookup_error(str(error))

        return (
            jsonify(
                fileId=file_id,
                receivedSize=received,
                chunkSize=copied,
                status="completed" if received == file.size else "receiving",
            ),
            200,
        )

    def finalize_file(session_id: str, file_id: str) -> tuple[Any, int]:
        session = store.get(session_id)
        if session is None:
            return _error("NOT_FOUND", "The upload session was not found.", 404)
        principal = authorize("finalize", session.owner)
        if principal != session.owner:
            return _error("FORBIDDEN", "The upload operation is not allowed.", 403)
        try:
            file = store.finalize(session_id, file_id)
        except LookupError as error:
            return _lookup_error(str(error))
        if file.upload_ref is None:
            return _error("INTERNAL_ERROR", "The upload could not be completed.", 500)
        LOGGER.info(
            "upload_file_completed",
            extra={
                "upload_session_id": session_id,
                "upload_file_id": file_id,
                "upload_ref": file.upload_ref,
            },
        )
        return (
            jsonify(
                uploadRef=file.upload_ref,
                batchId=session.batch_id,
                filename=file.filename,
                size=file.size,
                mediaType=file.media_type,
            ),
            200,
        )

    def cancel_session(session_id: str) -> tuple[Any, int]:
        session = store.get(session_id)
        if session is None:
            return _error("NOT_FOUND", "The upload session was not found.", 404)
        principal = authorize("cancel", session.owner)
        if principal != session.owner:
            return _error("FORBIDDEN", "The upload operation is not allowed.", 403)
        try:
            store.cancel(session_id)
        except LookupError as error:
            return _lookup_error(str(error))
        LOGGER.info(
            "upload_session_cancelled",
            extra={"upload_session_id": session_id},
        )
        return jsonify(sessionId=session_id, state="cancelled"), 200

    def cleanup() -> tuple[Any, int]:
        owner = authorize("cleanup", None)
        if owner is None:
            return _error("FORBIDDEN", "Cleanup is not allowed.", 403)
        removed = store.cleanup_expired()
        LOGGER.info(
            "upload_cleanup_completed",
            extra={"removed_staging_files": removed},
        )
        return jsonify(removedStagingFiles=removed), 200

    def resolve_file(upload_ref: str) -> tuple[Any, int]:
        resolved = store.resolve_completed(upload_ref)
        if resolved is None:
            return _error("NOT_FOUND", "The completed file was not found.", 404)
        principal = authorize("resolve", resolved.owner)
        if principal != resolved.owner:
            return _error("FORBIDDEN", "The upload operation is not allowed.", 403)
        return (
            jsonify(
                uploadRef=resolved.upload_ref,
                batchId=resolved.batch_id,
                filename=resolved.filename,
                size=resolved.size,
                mediaType=resolved.media_type,
            ),
            200,
        )

    server = app.server
    server.add_url_rule(
        f"{prefix}/sessions",
        endpoint=f"dash_file_uploader_create_{id(app)}",
        view_func=create_session,
        methods=["POST"],
    )
    server.add_url_rule(
        f"{prefix}/sessions/<session_id>",
        endpoint=f"dash_file_uploader_status_{id(app)}",
        view_func=get_status,
        methods=["GET"],
    )
    server.add_url_rule(
        f"{prefix}/sessions/<session_id>/files/<file_id>/chunks",
        endpoint=f"dash_file_uploader_chunk_{id(app)}",
        view_func=append_chunk,
        methods=["POST"],
    )
    server.add_url_rule(
        f"{prefix}/sessions/<session_id>/files/<file_id>/finalize",
        endpoint=f"dash_file_uploader_finalize_{id(app)}",
        view_func=finalize_file,
        methods=["POST"],
    )
    server.add_url_rule(
        f"{prefix}/sessions/<session_id>/cancel",
        endpoint=f"dash_file_uploader_cancel_{id(app)}",
        view_func=cancel_session,
        methods=["POST"],
    )
    server.add_url_rule(
        f"{prefix}/cleanup",
        endpoint=f"dash_file_uploader_cleanup_{id(app)}",
        view_func=cleanup,
        methods=["POST"],
    )
    server.add_url_rule(
        f"{prefix}/files/<upload_ref>",
        endpoint=f"dash_file_uploader_resolve_{id(app)}",
        view_func=resolve_file,
        methods=["GET"],
    )
