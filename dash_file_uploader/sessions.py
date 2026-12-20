"""Durable SQLite-backed upload sessions for the local storage profile."""

from __future__ import annotations

import hashlib
import os
import shutil
import sqlite3
import threading
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import IO

from dash_file_uploader.config import UploaderConfig


@dataclass(frozen=True, slots=True)
class UploadFile:
    file_id: str
    filename: str
    size: int
    media_type: str | None
    received_size: int
    state: str
    upload_ref: str | None


@dataclass(frozen=True, slots=True)
class UploadSession:
    session_id: str
    owner: str
    state: str
    batch_id: str
    created_at: int
    updated_at: int
    expires_at: int
    files: tuple[UploadFile, ...]


@dataclass(frozen=True, slots=True)
class ResolvedCompletedFile:
    owner: str
    upload_ref: str
    batch_id: str
    filename: str
    size: int
    media_type: str | None


class UploadStore:
    """SQLite session metadata plus root-relative local storage keys."""

    def __init__(self, config: UploaderConfig) -> None:
        self.config = config
        if config.database_path is None:
            raise RuntimeError("Uploader database path is not configured")
        self.database_path = config.database_path
        self.database_path.parent.mkdir(parents=True, exist_ok=True)
        (config.storage_root / "staging").mkdir(parents=True, exist_ok=True)
        (config.storage_root / "completed").mkdir(parents=True, exist_ok=True)
        self._local = threading.local()
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = getattr(self._local, "connection", None)
        if connection is None:
            connection = sqlite3.connect(
                self.database_path,
                timeout=30,
                isolation_level=None,
                check_same_thread=False,
            )
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA foreign_keys = ON")
            connection.execute("PRAGMA busy_timeout = 30000")
            self._local.connection = connection
        return connection

    def _initialize(self) -> None:
        connection = self._connect()
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS upload_sessions (
                session_id TEXT PRIMARY KEY,
                owner TEXT NOT NULL,
                state TEXT NOT NULL,
                batch_id TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS upload_files (
                file_id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL REFERENCES upload_sessions(session_id) ON DELETE CASCADE,
                filename TEXT NOT NULL,
                declared_size INTEGER NOT NULL,
                media_type TEXT,
                received_size INTEGER NOT NULL DEFAULT 0,
                state TEXT NOT NULL,
                upload_ref TEXT,
                staging_path TEXT NOT NULL,
                final_path TEXT
            );

            CREATE INDEX IF NOT EXISTS upload_sessions_expiry
                ON upload_sessions(expires_at);

            CREATE TABLE IF NOT EXISTS upload_chunks (
                file_id TEXT NOT NULL REFERENCES upload_files(file_id) ON DELETE CASCADE,
                chunk_offset INTEGER NOT NULL,
                chunk_length INTEGER NOT NULL,
                sha256 TEXT,
                PRIMARY KEY (file_id, chunk_offset)
            );
            """
        )

    @staticmethod
    def _now() -> int:
        return int(datetime.now(timezone.utc).timestamp())

    def create(
        self,
        owner: str,
        files: list[tuple[str, int, str | None]],
        now: int | None = None,
    ) -> UploadSession:
        timestamp = self._now() if now is None else now
        session_id = uuid.uuid4().hex
        batch_id = uuid.uuid4().hex
        expires_at = timestamp + self.config.limits.idle_timeout_seconds
        connection = self._connect()
        active_sessions = connection.execute(
            """
            SELECT COUNT(DISTINCT session_id)
            FROM upload_sessions
            WHERE owner = ? AND state IN ('created', 'receiving')
            """,
            (owner,),
        ).fetchone()[0]
        if active_sessions >= self.config.limits.max_concurrent_transfers_per_user:
            raise LookupError("LIMIT_EXCEEDED")

        active_staging = connection.execute(
            """
            SELECT COALESCE(SUM(received_size), 0)
            FROM upload_files
            WHERE session_id IN (
                SELECT session_id FROM upload_sessions
                WHERE owner = ? AND state IN ('created', 'receiving')
            )
            """,
            (owner,),
        ).fetchone()[0]
        if active_staging + sum(file_size for _, file_size, _ in files) > (
            self.config.limits.max_staging_size_bytes_per_user
        ):
            raise LookupError("LIMIT_EXCEEDED")

        with connection:
            connection.execute(
                """
                INSERT INTO upload_sessions
                    (session_id, owner, state, batch_id, created_at, updated_at, expires_at)
                VALUES (?, ?, 'created', ?, ?, ?, ?)
                """,
                (session_id, owner, batch_id, timestamp, timestamp, expires_at),
            )
            for filename, size, media_type in files:
                file_id = uuid.uuid4().hex
                staging_path = self.config.storage_root / "staging" / session_id / f"{file_id}.part"
                staging_key = f"staging/{session_id}/{file_id}.part"
                staging_path.parent.mkdir(parents=True, exist_ok=True)
                staging_path.touch()
                connection.execute(
                    """
                    INSERT INTO upload_files
                        (file_id, session_id, filename, declared_size, media_type,
                         received_size, state, staging_path)
                    VALUES (?, ?, ?, ?, ?, 0, 'created', ?)
                    """,
                    (file_id, session_id, filename, size, media_type, staging_key),
                )

        session = self.get(session_id)
        if session is None:
            raise LookupError("INTERNAL_ERROR")
        return session

    def get(self, session_id: str) -> UploadSession | None:
        connection = self._connect()
        row = connection.execute(
            "SELECT * FROM upload_sessions WHERE session_id = ?",
            (session_id,),
        ).fetchone()
        if row is None:
            return None

        files = tuple(
            UploadFile(
                file_id=file_row["file_id"],
                filename=file_row["filename"],
                size=file_row["declared_size"],
                media_type=file_row["media_type"],
                received_size=file_row["received_size"],
                state=file_row["state"],
                upload_ref=file_row["upload_ref"],
            )
            for file_row in connection.execute(
                """
                SELECT file_id, filename, declared_size, media_type,
                       received_size, state, upload_ref
                FROM upload_files
                WHERE session_id = ?
                ORDER BY rowid
                """,
                (session_id,),
            )
        )
        return UploadSession(
            session_id=row["session_id"],
            owner=row["owner"],
            state=row["state"],
            batch_id=row["batch_id"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            expires_at=row["expires_at"],
            files=files,
        )

    def get_file(self, session_id: str, file_id: str) -> UploadFile | None:
        session = self.get(session_id)
        if session is None:
            return None
        return next((file for file in session.files if file.file_id == file_id), None)

    def staging_path(self, session_id: str, file_id: str) -> Path | None:
        row = (
            self._connect()
            .execute(
                """
            SELECT 1
            FROM upload_files
            WHERE session_id = ? AND file_id = ?
            """,
                (session_id, file_id),
            )
            .fetchone()
        )
        if row is None:
            return None
        return self.config.storage_root / "staging" / session_id / f"{file_id}.part"

    def append_chunk(
        self,
        session_id: str,
        file_id: str,
        offset: int,
        chunk: IO[bytes],
        sha256: str | None = None,
        now: int | None = None,
    ) -> tuple[int, int]:
        """Append a chunk and return (received size, staged size)."""
        session = self.get(session_id)
        if session is None:
            raise LookupError("NOT_FOUND")
        if session.state in {"cancelled", "expired", "failed", "completed", "finalizing"}:
            raise LookupError("INVALID_STATE")
        timestamp = self._now() if now is None else now
        if timestamp >= session.expires_at:
            self.expire(session_id, timestamp)
            raise LookupError("UPLOAD_EXPIRED")
        if timestamp - session.created_at >= self.config.limits.max_session_age_seconds:
            self.expire(session_id, timestamp)
            raise LookupError("UPLOAD_EXPIRED")

        file = self.get_file(session_id, file_id)
        if file is None:
            raise LookupError("NOT_FOUND")
        if file.state in {"cancelled", "failed", "completed"}:
            raise LookupError("INVALID_STATE")

        staging_path = self.staging_path(session_id, file_id)
        if staging_path is None:
            raise LookupError("NOT_FOUND")

        limit = self.config.limits
        connection = self._connect()
        connection.execute("BEGIN IMMEDIATE")
        try:
            current_file = connection.execute(
                """
                SELECT received_size, declared_size, state
                FROM upload_files
                WHERE session_id = ? AND file_id = ?
                """,
                (session_id, file_id),
            ).fetchone()
            if current_file is None:
                raise LookupError("NOT_FOUND")
            if current_file["state"] in {"cancelled", "failed", "completed"}:
                raise LookupError("INVALID_STATE")
            if current_file["received_size"] != file.received_size:
                file = UploadFile(
                    file_id=file.file_id,
                    filename=file.filename,
                    size=current_file["declared_size"],
                    media_type=file.media_type,
                    received_size=current_file["received_size"],
                    state=current_file["state"],
                    upload_ref=file.upload_ref,
                )
            offset_received = current_file["received_size"]
            active_staging = connection.execute(
                """
                SELECT COALESCE(SUM(received_size), 0)
                FROM upload_files
                WHERE session_id IN (
                    SELECT session_id FROM upload_sessions
                    WHERE owner = (
                        SELECT owner FROM upload_sessions WHERE session_id = ?
                    ) AND state IN ('created', 'receiving')
                )
                """,
                (session_id,),
            ).fetchone()[0]
            if active_staging > limit.max_staging_size_bytes_per_user:
                raise LookupError("LIMIT_EXCEEDED")
            if offset != file.received_size:
                existing = connection.execute(
                    """
                    SELECT chunk_length, sha256
                    FROM upload_chunks
                    WHERE file_id = ? AND chunk_offset = ?
                    """,
                    (file_id, offset),
                ).fetchone()
                if existing is not None:
                    if (
                        sha256 is not None
                        and existing["sha256"] is not None
                        and existing["sha256"].lower() != sha256.lower()
                    ):
                        raise LookupError("INVALID_REQUEST")
                    if sha256 is not None and existing["sha256"] is None:
                        connection.execute(
                            """
                            UPDATE upload_chunks
                            SET sha256 = ?
                            WHERE file_id = ? AND chunk_offset = ?
                            """,
                            (sha256, file_id, offset),
                        )
                    connection.execute("COMMIT")
                    return file.received_size, 0
                raise LookupError("INVALID_REQUEST")

            if file.received_size >= file.size:
                raise LookupError("LIMIT_EXCEEDED")

            received = file.received_size
            staging_path.parent.mkdir(parents=True, exist_ok=True)
            digest = hashlib.sha256()
            with staging_path.open("ab") as destination:
                remaining = min(limit.max_request_size_bytes, file.size - received)
                copied = 0
                while copied < remaining:
                    data = chunk.read(min(64 * 1024, remaining - copied))
                    if not data:
                        break
                    digest.update(data)
                    destination.write(data)
                    copied += len(data)

            received += copied
            if active_staging - offset_received + received > limit.max_staging_size_bytes_per_user:
                with staging_path.open("r+b") as staged:
                    staged.truncate(offset_received)
                raise LookupError("LIMIT_EXCEEDED")
            actual_digest = digest.hexdigest()
            if sha256 is not None and sha256.lower() != actual_digest:
                with staging_path.open("r+b") as staged:
                    staged.truncate(file.received_size)
                raise LookupError("INTEGRITY_FAILED")

            connection.execute(
                """
                UPDATE upload_files
                SET received_size = ?, state = 'receiving'
                WHERE session_id = ? AND file_id = ?
                """,
                (received, session_id, file_id),
            )
            connection.execute(
                """
                UPDATE upload_sessions
                SET state = 'receiving', updated_at = ?, expires_at = ?
                WHERE session_id = ?
                """,
                (
                    timestamp,
                    timestamp + limit.idle_timeout_seconds,
                    session_id,
                ),
            )
            connection.execute(
                """
                INSERT INTO upload_chunks
                    (file_id, chunk_offset, chunk_length, sha256)
                VALUES (?, ?, ?, ?)
                """,
                (file_id, offset, copied, sha256),
            )
            connection.execute("COMMIT")
            return received, copied
        except LookupError:
            connection.execute("ROLLBACK")
            raise
        except Exception:
            connection.execute("ROLLBACK")
            raise

    def finalize(self, session_id: str, file_id: str, now: int | None = None) -> UploadFile:
        session = self.get(session_id)
        if session is None:
            raise LookupError("NOT_FOUND")
        if session.state in {"cancelled", "expired", "failed"}:
            raise LookupError("INVALID_STATE")
        timestamp = self._now() if now is None else now
        if timestamp >= session.expires_at:
            self.expire(session_id, timestamp)
            raise LookupError("UPLOAD_EXPIRED")
        if timestamp - session.created_at >= self.config.limits.max_session_age_seconds:
            self.expire(session_id, timestamp)
            raise LookupError("UPLOAD_EXPIRED")

        file = self.get_file(session_id, file_id)
        if file is None:
            raise LookupError("NOT_FOUND")
        if file.state == "completed":
            if file.upload_ref is None:
                raise LookupError("INTERNAL_ERROR")
            return file
        staging_path = self.staging_path(session_id, file_id)
        if staging_path is None:
            raise LookupError("NOT_FOUND")
        connection = self._connect()
        connection.execute("BEGIN IMMEDIATE")
        try:
            current_file = connection.execute(
                """
                SELECT received_size, declared_size, state, upload_ref
                FROM upload_files
                WHERE session_id = ? AND file_id = ?
                """,
                (session_id, file_id),
            ).fetchone()
            if current_file is None:
                raise LookupError("NOT_FOUND")
            if current_file["state"] == "completed":
                if current_file["upload_ref"] is None:
                    raise LookupError("INTERNAL_ERROR")
                connection.execute("COMMIT")
                completed_file = self.get_file(session_id, file_id)
                if completed_file is None:
                    raise LookupError("INTERNAL_ERROR")
                return completed_file
            if current_file["state"] in {"cancelled", "expired", "failed", "finalizing"}:
                raise LookupError("INVALID_STATE")

            if not staging_path.is_file():
                raise LookupError("INTEGRITY_FAILED")
            actual_size = staging_path.stat().st_size
            if (
                actual_size != current_file["declared_size"]
                or current_file["received_size"] != current_file["declared_size"]
            ):
                raise LookupError("INTEGRITY_FAILED")

            connection.execute(
                """
                UPDATE upload_files SET state = 'finalizing'
                WHERE session_id = ? AND file_id = ?
                """,
                (session_id, file_id),
            )
            connection.execute(
                """
                UPDATE upload_sessions SET state = 'finalizing', updated_at = ?
                WHERE session_id = ?
                """,
                (timestamp, session_id),
            )

            upload_ref = uuid.uuid4().hex
            final_path = self.config.storage_root / "completed" / f"{upload_ref}.bin"
            final_path.parent.mkdir(parents=True, exist_ok=True)
            temporary_path = final_path.with_name(f".{upload_ref}.tmp")
            with staging_path.open("rb") as source, temporary_path.open("wb") as destination:
                shutil.copyfileobj(source, destination, length=1024 * 1024)
                destination.flush()
                os.fsync(destination.fileno())
            os.replace(temporary_path, final_path)

            connection.execute(
                """
                UPDATE upload_files
                SET state = 'completed', upload_ref = ?, final_path = ?
                WHERE session_id = ? AND file_id = ?
                """,
                (
                    upload_ref,
                    f"completed/{upload_ref}.bin",
                    session_id,
                    file_id,
                ),
            )
            connection.execute(
                """
                UPDATE upload_sessions
                SET updated_at = ?, expires_at = ?
                WHERE session_id = ?
                """,
                (
                    timestamp,
                    timestamp + self.config.limits.idle_timeout_seconds,
                    session_id,
                ),
            )

            completed = self.get(session_id)
            if completed is None:
                raise LookupError("INTERNAL_ERROR")
            if all(item.state == "completed" for item in completed.files):
                connection.execute(
                    """
                    UPDATE upload_sessions
                    SET state = 'completed', updated_at = ?
                    WHERE session_id = ?
                    """,
                    (timestamp, session_id),
                )
            connection.execute("COMMIT")
            completed_file = self.get_file(session_id, file_id)
            if completed_file is None:
                raise LookupError("INTERNAL_ERROR")
            return completed_file
        except LookupError:
            connection.execute("ROLLBACK")
            raise
        except Exception:
            connection.execute("ROLLBACK")
            raise

    def resolve_completed(self, upload_ref: str) -> ResolvedCompletedFile | None:
        row = (
            self._connect()
            .execute(
                """
                SELECT s.owner, s.batch_id, f.filename, f.declared_size, f.media_type
                FROM upload_files f
                JOIN upload_sessions s ON s.session_id = f.session_id
                WHERE f.upload_ref = ? AND f.state = 'completed'
                """,
                (upload_ref,),
            )
            .fetchone()
        )
        if row is None:
            return None
        return ResolvedCompletedFile(
            owner=row["owner"],
            upload_ref=upload_ref,
            batch_id=row["batch_id"],
            filename=row["filename"],
            size=row["declared_size"],
            media_type=row["media_type"],
        )

    def cancel(self, session_id: str, now: int | None = None) -> None:
        session = self.get(session_id)
        if session is None:
            raise LookupError("NOT_FOUND")
        if session.state in {"completed", "finalizing"}:
            raise LookupError("INVALID_STATE")
        timestamp = self._now() if now is None else now
        connection = self._connect()
        with connection:
            connection.execute(
                """
                UPDATE upload_sessions
                SET state = 'cancelled', updated_at = ?, expires_at = ?
                WHERE session_id = ?
                """,
                (timestamp, timestamp, session_id),
            )
            connection.execute(
                "UPDATE upload_files SET state = 'cancelled' WHERE session_id = ?",
                (session_id,),
            )

    def expire(self, session_id: str, now: int | None = None) -> None:
        timestamp = self._now() if now is None else now
        connection = self._connect()
        session = self.get(session_id)
        if session is None:
            return
        with connection:
            connection.execute(
                "UPDATE upload_sessions SET state = 'expired', updated_at = ? WHERE session_id = ?",
                (timestamp, session_id),
            )
            connection.execute(
                "UPDATE upload_files SET state = 'expired' WHERE session_id = ?",
                (session_id,),
            )

    def cleanup_expired(self, now: int | None = None) -> int:
        timestamp = self._now() if now is None else now
        connection = self._connect()
        rows = connection.execute(
            """
            SELECT session_id, state
            FROM upload_sessions
            WHERE (
                expires_at <= ?
                OR created_at + ? <= ?
            ) AND state != 'completed'
            """,
            (
                timestamp,
                self.config.limits.max_session_age_seconds,
                timestamp,
            ),
        ).fetchall()
        removed = 0
        for row in rows:
            session_id = row["session_id"]
            state = row["state"]
            staging_dir = self.config.storage_root / "staging" / session_id
            if staging_dir.exists():
                for path in staging_dir.iterdir():
                    if path.is_file():
                        path.unlink()
                        removed += 1
                staging_dir.rmdir()
            if state != "cancelled":
                self.expire(session_id, timestamp)
        return removed
