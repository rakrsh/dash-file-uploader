Usage guide
===========

Configure an app-scoped upload policy
-------------------------------------

Every Dash app must provide an authorizer. The authorizer receives the Flask
request, operation name, and existing owner for operations after creation:

.. code-block:: python

   from pathlib import Path
   from dash import Dash
   from flask import Request
   from dash_file_uploader import UploaderConfig, configure_uploader

   def authorize(request: Request, operation: str, owner: str | None) -> str | None:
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
           storage_root=Path("/srv/dash-uploads"),
           database_path=Path("/srv/dash-uploads/sessions.sqlite3"),
           authorizer=authorize,
       ),
   )

The app layout can then include ``FileUploader``:

.. code-block:: python

   import dash_file_uploader
   app.layout = dash_file_uploader.FileUploader(
       id="uploader",
       maxFileSize=1_073_741_824,
       maxFiles=10,
   )

UI framework compatibility
--------------------------

The uploader is an ordinary Dash component and can be nested in layouts from
Dash Enterprise Design Kit, Dash Bootstrap Components (DBC), or Dash Mantine
Components (DMC). These libraries remain optional dependencies: this package
does not import or require them.

DBC example:

.. code-block:: python

   import dash_bootstrap_components as dbc
   from dash_file_uploader import FileUploader

   app.layout = dbc.Container(
       dbc.Card(
           dbc.CardBody(
               FileUploader(id="uploader", className="app-uploader")
           )
       ),
       fluid=True,
   )

DMC example:

.. code-block:: python

   import dash_mantine_components as dmc
   from dash_file_uploader import FileUploader

   app.layout = dmc.MantineProvider(
       theme={"primaryColor": "teal"},
       children=dmc.Paper(
           FileUploader(id="uploader", className="app-uploader"),
           p="md",
           withBorder=True,
       ),
   )

For Design Kit and application-specific themes, use the standard Dash
``className`` and ``style`` props. The uploader inherits Bootstrap body,
border, and primary color variables when present, and Mantine text, body,
border, and primary-color variables when present. Override its component
tokens directly with ``style`` or your app stylesheet:

.. code-block:: python

   FileUploader(
       id="uploader",
       className="app-uploader",
       style={
           "--dash-file-uploader-accent": "var(--app-accent, #2563eb)",
           "--dash-file-uploader-surface": "var(--app-surface, transparent)",
       },
   )

``className`` is applied to the uploader root; ``style`` sets its inline
styles and CSS custom properties. Framework providers and CSS must still be
configured by the host app as usual.

Callback results
----------------

``uploadEvents`` reports per-file lifecycle transitions. ``accepted`` means the
server created and authorized a session. It does not mean that bytes have been
transferred or that finalization succeeded.

``completedFiles`` contains only server-confirmed references and safe metadata:

.. code-block:: python

   from dash import callback, Input, Output

   @callback(
       Output("upload-status", "children"),
       Input("uploader", "completedFiles"),
       prevent_initial_call=True,
   )
   def show_completion(files):
       count = len(files or [])
       if count == 0:
           return ""
       noun = "file" if count == 1 else "files"
       return f"{count} {noun} uploaded successfully."

Use ``resolve_completed_file(app, upload_ref, principal)`` before application
code consumes a completed reference.

Browser restrictions
--------------------

``maxFileSize``, ``maxFiles``, and ``acceptedFileTypes`` are browser feedback
only. The server independently enforces upload limits and must remain the
authoritative policy boundary. If ``acceptedFileTypes`` is omitted or empty,
the picker allows any file type. Set it only as a convenience filter; clients
can bypass it. Validate file contents and scan uploads in application code
before processing untrusted files.

Default server limits
---------------------

``UploadLimits`` starts with the following policy ceilings. An application may
lower them, but cannot raise them:

.. list-table::
   :header-rows: 1

   * - Limit
     - Default maximum
   * - One file
     - 5 GiB
   * - One chunk/request body
     - 64 MiB
   * - Files per batch
     - 10
   * - Total bytes per batch
     - 10 GiB
   * - Concurrent transfers per user
     - 3
   * - Staged bytes per user
     - 10 GiB
   * - Idle session lifetime
     - 24 hours
   * - Maximum session age
     - 7 days

The component sends chunks no larger than the request limit. The reverse
proxy/server request-body limit must allow at least that many bytes (64 MiB
with defaults). Browser ``maxFileSize`` is a user-interface restriction; set
the server-side ``UploadLimits`` as well because clients can bypass browser
checks. Limits are per configured Dash app, and actual disk capacity and
deployment-level quotas must also be considered.
