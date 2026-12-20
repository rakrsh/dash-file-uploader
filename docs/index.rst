Dash File Uploader
==================

A secure, app-scoped file-upload component for Plotly Dash.

The component provides a custom file picker and queue, then transfers files to
an app-scoped HTTP API in bounded chunks. The server authorizes each operation,
validates limits independently of browser restrictions, records session state
in SQLite, and publishes completed files on the configured filesystem. Dash
callbacks receive upload lifecycle events and server-confirmed completion
references.

.. figure:: _static/uploader-preview.svg
   :alt: Illustrative preview of the uploader dropzone, file queue, progress bar, and completed state. This is a conceptual illustration, not a screenshot.
   :align: center
   :class: documentation-visual
   :width: 100%

   The interface keeps file selection, per-file progress, and completion status
   visible in one queue.

.. toctree::
   :maxdepth: 2
   :caption: Guide

   guide
   examples
   deployment
   operations
   migration

.. toctree::
   :maxdepth: 2
   :caption: Reference

   reference/python_api
   reference/component_props

Quick start
-----------

Install the package and configure the app:

.. code-block:: console

   pip install dash-file-uploader

.. code-block:: python

   import os
   from pathlib import Path
   from dash import Dash
   from flask import Request
   from dash_file_uploader import (
       FileUploader,
       UploaderConfig,
       configure_uploader,
   )

   def authorize(request: Request, operation: str, owner: str | None) -> str | None:
       user_id = request.headers.get("X-User-ID")
       if user_id is None or (owner is not None and owner != user_id):
           return None
       return user_id

   app = Dash(__name__)
   storage_root = Path(os.environ["DASH_FILE_UPLOADER_STORAGE_ROOT"])
   configure_uploader(
       app,
       UploaderConfig(
           storage_root=storage_root,
           database_path=storage_root / "sessions.sqlite3",
           authorizer=authorize,
       ),
   )
   app.layout = FileUploader(
       id="uploader",
       maxFileSize=1024 * 1024 * 1024,
       maxFiles=10,
   )

The picker accepts any file type by default. ``acceptedFileTypes`` is an
optional browser-side filter, not server-side validation.

The example assumes the host app authenticates users and supplies the
``X-User-ID`` header. Replace this with the app's trusted identity mechanism;
never trust a client-controlled identity header without validating it.

Upload lifecycle
----------------

.. figure:: _static/upload-flow.svg
   :alt: Five-step upload lifecycle from file selection to a server-confirmed Dash callback reference.
   :align: center
   :class: documentation-visual
   :width: 100%

   Browser-side settings provide feedback. Server authorization, limits,
   integrity checks, and finalization determine which uploads are accepted.

Implemented architecture
------------------------

The first-release profile runs the upload API, SQLite session database, and
filesystem storage on one host. The same profile works on Windows, Linux, or a
single-host container when the configured storage root is persistent and
writable.

.. figure:: _static/architecture.svg
   :alt: Browser uploader communicating with a Dash and Flask upload API, SQLite session state, and persistent local staging and completed-file storage on one Windows or Linux host or single-host container.
   :align: center
   :class: architecture-diagram
   :width: 100%

   The database stores paths relative to the configured storage root, so the
   volume can be mounted at a different absolute path after relocation. This
   does not make SQLite and local filesystem storage a multi-host solution;
   network filesystems and multi-host replicas remain unsupported.

What is supported
-----------------

* Multiple files per batch, with optional browser-side file type, count, and
  size restrictions plus independent server-side limits.
* Chunked uploads, byte-offset validation, duplicate-chunk idempotency, and
  SHA-256 integrity verification.
* Server-authorized session status, cancellation, expiry cleanup, and
  best-effort browser reload recovery using IndexedDB.
* Dash lifecycle callbacks and opaque references for server-confirmed files.
* Windows/Linux hosts and single-host containers using persistent local
  storage plus SQLite. Network filesystems and multi-host replicas are not
  supported by the first-release storage profile.

The repository runs Playwright smoke tests against Chromium, Firefox, and
WebKit. Cypress exercises the callback-enabled sample app in Chromium. These
test matrices describe CI coverage, not a guarantee about every browser or
deployment configuration. Object storage adapters and deployment-specific
authentication remain the host application's responsibility.

Documentation versions
----------------------

The ``dev`` edition tracks ``main``. Stable semantic-version tags are published
as versioned release editions (for example, ``/v0.1.0/``) and can be selected
from the Version menu in the sidebar. Prerelease tags are not included.
