Deployment
==========

Local storage profile
---------------------

The first supported profile uses a local filesystem for staging/completed
objects and SQLite for durable session metadata. The implementation uses
``pathlib`` paths and server-generated relative storage keys; it is supported
on Windows and Linux hosts. For containers, use one host/container replica
with a durable writable volume mounted at the configured storage root.

The default storage root is created under the operating system's temporary
directory and is intended for development and tests. Production deployments
must set an explicit durable path. Keep the SQLite database on the same local
volume as the storage root so the database and uploaded objects survive
restarts together.
The database stores root-relative storage keys, so the configured root may
differ between hosts; preserve the ``staging/`` and ``completed/`` layout when
moving the volume.

.. figure:: _static/architecture.svg
   :alt: Single-host architecture with a browser uploader, Dash and Flask API, SQLite session state, and persistent staging and completed-file storage.
   :align: center
   :class: architecture-diagram
   :width: 100%

   Keep the database and uploaded files on the same supported local volume.
   This profile does not support network filesystems or multi-host replicas.

Deployment requirements:

* Give the application identity write and delete permissions for the storage
  root and SQLite database. This applies to the host account on Windows/Linux
  and the container's effective UID/GID for bind-mounted volumes.
* Every worker process on one host must use the same storage root and SQLite
  database on a local filesystem.
* Do not place the SQLite database on NFS, SMB, or another network filesystem,
  or share this profile across hosts. Multi-host replicas require a
  transactional database and shared object-storage backend, which this profile
  does not currently provide.
* Expose the API same-origin and apply host-app CSRF protection.
* Configure proxies for at least a 64 MiB request body.
* Run ``cleanup_expired_uploads(app)`` periodically.
* Back up and delete completed objects according to host policy.

Container volume example
------------------------

Mount persistent storage and point the app at the path inside the container.
The host path can differ across platforms; only the container path is passed to
the app:

Typical roots are ``C:\ProgramData\DashFileUploader`` on Windows,
``/var/lib/dash-file-uploader`` on Linux, and
``/var/lib/dash-file-uploader`` inside a Linux container.

.. code-block:: yaml

   services:
     dash:
       environment:
         DASH_FILE_UPLOADER_STORAGE_ROOT: /var/lib/dash-file-uploader
       volumes:
         - uploader-data:/var/lib/dash-file-uploader

   volumes:
     uploader-data:

Configure the app from that environment variable:

.. code-block:: python

   import os
   from pathlib import Path
   from dash_file_uploader import UploaderConfig

   storage_root = Path(os.environ["DASH_FILE_UPLOADER_STORAGE_ROOT"])
   config = UploaderConfig(
       storage_root=storage_root,
       database_path=storage_root / "sessions.sqlite3",
       authorizer=authorize,
   )

The container must run with an identity that can write to the mounted volume.
For local development, set the variable to a writable Windows or Linux
directory and use the same configuration.

HTTP endpoints
--------------

* ``POST /sessions`` creates a session.
* ``GET /sessions/<session_id>`` reads an authorized session.
* ``POST /sessions/<session_id>/files/<file_id>/chunks`` uploads an offset chunk.
* ``POST /sessions/<session_id>/files/<file_id>/finalize`` verifies and publishes.
* ``POST /sessions/<session_id>/cancel`` cancels a session.
* ``POST /cleanup`` removes expired staging data.
* ``GET /files/<upload_ref>`` resolves an authorized completed reference.
