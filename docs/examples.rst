Examples
========

Runnable sample apps
--------------------

The repository includes two runnable Dash apps in ``examples/``:

* ``basic_app.py`` shows the uploader with server-side authorization and
  upload limits configured.
* ``callback_app.py`` additionally shows a concise accessible success message
  from a Dash callback. It does not display raw upload metadata and is also
  used by the Cypress browser integration tests.

Run either from the repository root with ``uv run python -m examples.basic_app``
or ``uv run python -m examples.callback_app``. Both use a fixed example
identity and a temporary local storage directory for demonstration/testing
only. They allow files up to 1 GiB and use 64 MiB chunks; replace the
authorizer and storage configuration before deploying.

Basic upload layout
-------------------

After configuring the app-scoped API with a trusted authorizer as shown in the
usage guide, add the component to the layout:

.. code-block:: python

   from dash import html
   import dash_file_uploader
   app.layout = html.Div([
       dash_file_uploader.FileUploader(
           id="uploader",
           maxFileSize=10 * 1024 * 1024,
           maxFiles=3,
       )
   ])

The picker accepts any file type by default. ``acceptedFileTypes`` is an
optional browser-side filter, not server-side validation.

The default configuration requires a host authorizer. An application that runs
without one will receive HTTP authentication or authorization errors. The
sample apps provide a fixed development-only identity so they can be run
locally without an authentication system.
