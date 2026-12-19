Dash File Uploader
==================

A secure, app-scoped file-upload component for Plotly Dash.

The component embeds an Uppy Dashboard and transfers files to an app-scoped
HTTP API in bounded chunks. The server authorizes each operation, validates
limits independently of browser restrictions, records session state in
SQLite, and publishes completed files on the configured filesystem. Dash
callbacks receive upload lifecycle events and server-confirmed completion
references.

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
   configure_uploader(
       app,
       UploaderConfig(
           storage_root=Path("/srv/dash-uploads"),
           database_path=Path("/srv/dash-uploads/sessions.sqlite3"),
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

What is supported
-----------------

* Multiple files per batch, with optional browser-side file type, count, and
  size restrictions plus independent server-side limits.
* Chunked uploads, byte-offset validation, duplicate-chunk idempotency, and
  SHA-256 integrity verification.
* Server-authorized session status, cancellation, expiry cleanup, and
  best-effort browser reload recovery using IndexedDB.
* Dash lifecycle callbacks and opaque references for server-confirmed files.
* Local or shared-filesystem storage with a shared SQLite session database.

The repository runs Playwright smoke tests against Chromium, Firefox, and
WebKit. Cypress exercises the callback-enabled sample app in Chromium. These
test matrices describe CI coverage, not a guarantee about every browser or
deployment configuration. Object storage adapters and deployment-specific
authentication remain the host application's responsibility.

Documentation versions
----------------------

The ``dev`` edition tracks ``main``. Stable semantic-version tags are published
as release editions. Prerelease tags are not included.
