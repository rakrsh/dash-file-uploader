Migration guide
===============

``dash-file-uploader`` is a clean API and does not preserve undocumented legacy
behavior from predecessor packages.

Replace module-global upload configuration with ``configure_uploader(app, UploaderConfig(...))``.
Replace client-derived filenames and upload IDs with opaque server references.
Replace callback file paths or status objects with ``uploadEvents`` and
``completedFiles``. Resolve completed references through
``resolve_completed_file``.

See the repository ``MIGRATION.md`` for detailed predecessor migration notes.
