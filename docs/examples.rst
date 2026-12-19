Examples
========

Basic upload layout
-------------------

.. code-block:: python

   from dash import Dash, html
   import dash_file_uploader
   from dash_file_uploader import UploaderConfig, configure_uploader

   app = Dash(__name__)
   configure_uploader(app, UploaderConfig())
   app.layout = html.Div([
       dash_file_uploader.FileUploader(
           id="uploader",
           maxFileSize=10 * 1024 * 1024,
           maxFiles=3,
           acceptedFileTypes=[".txt", ".pdf", "image/*"],
       )
   ])

The default configuration requires a host authorizer. An application that runs
without one will receive HTTP authentication or authorization errors.
