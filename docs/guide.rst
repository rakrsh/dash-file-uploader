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
       acceptedFileTypes=[".pdf", ".csv", "image/*"],
   )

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
       Input("uploader", "uploadEvents"),
       prevent_initial_call=True,
   )
   def show_events(events):
       return str(events)

Use ``resolve_completed_file(app, upload_ref, principal)`` before application
code consumes a completed reference.

Browser restrictions
--------------------

``maxFileSize``, ``maxFiles``, and ``acceptedFileTypes`` are browser feedback
only. The server independently enforces upload limits and must remain the
authoritative policy boundary.
