Deployment
==========

Local shared-volume profile
---------------------------

The first supported profile uses a shared filesystem for staging/completed
objects and SQLite for durable session metadata. Every application worker must
share the configured storage root and database path.

Deployment requirements:

* Set write permissions for the storage root and SQLite database.
* Use storage that supports the SQLite deployment and multi-worker assumptions.
* Expose the API same-origin and apply host-app CSRF protection.
* Configure proxies for at least a 64 MiB request body.
* Run ``cleanup_expired_uploads(app)`` periodically.
* Back up and delete completed objects according to host policy.

HTTP endpoints
--------------

* ``POST /sessions`` creates a session.
* ``GET /sessions/<session_id>`` reads an authorized session.
* ``POST /sessions/<session_id>/files/<file_id>/chunks`` uploads an offset chunk.
* ``POST /sessions/<session_id>/files/<file_id>/finalize`` verifies and publishes.
* ``POST /sessions/<session_id>/cancel`` cancels a session.
* ``POST /cleanup`` removes expired staging data.
* ``GET /files/<upload_ref>`` resolves an authorized completed reference.
