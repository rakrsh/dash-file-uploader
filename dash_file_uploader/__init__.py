"""Python foundations for the Dash file uploader."""

from dash_file_uploader.app import (
    cleanup_expired_uploads,
    configure_uploader,
    get_uploader_config,
    resolve_completed_file,
)
from dash_file_uploader.config import UploaderConfig, UploadLimits
from dash_file_uploader.contracts import (
    CompletedFile,
    UploadErrorCode,
    UploadEvent,
    UploadEventStatus,
)
from dash_file_uploader.FileUploader import FileUploader

__all__ = [
    "CompletedFile",
    "FileUploader",
    "UploadErrorCode",
    "UploadEvent",
    "UploadEventStatus",
    "UploadLimits",
    "UploaderConfig",
    "configure_uploader",
    "cleanup_expired_uploads",
    "get_uploader_config",
    "resolve_completed_file",
]

__version__ = "0.1.0b1"

_js_dist: list[dict[str, str | None]] = [
    {
        "relative_package_path": "dash_file_uploader.min.js",
        "external_url": None,
        "namespace": "dash_file_uploader",
    }
]

_css_dist: list[dict[str, str | None]] = []
