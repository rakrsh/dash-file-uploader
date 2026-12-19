Dash File Uploader
==================

A secure, app-scoped file-upload component for Plotly Dash.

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

   from dash import Dash
   import dash_file_uploader

   app = Dash(__name__)
   app.layout = dash_file_uploader.FileUploader(
       id="uploader",
       maxFileSize=1024 * 1024 * 1024,
       maxFiles=10,
       acceptedFileTypes=[".pdf", "image/*"],
   )

Documentation versions
----------------------

The ``dev`` edition tracks ``main``. Stable semantic-version tags are published
as release editions. Prerelease tags are not included.
