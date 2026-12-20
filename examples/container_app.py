"""Run the persistent-storage container example with a configured storage root."""

import os
from pathlib import Path

from dash import Dash

from examples.sample_apps import create_sample_app


def create_container_app() -> Dash:
    storage_root = os.environ.get("DASH_FILE_UPLOADER_STORAGE_ROOT")
    if not storage_root:
        raise RuntimeError("DASH_FILE_UPLOADER_STORAGE_ROOT must be set.")
    return create_sample_app(storage_root=Path(storage_root), show_callback=True)


def main() -> None:
    app = create_container_app()
    port = int(os.environ.get("PORT", "8050"))
    app.run(host="127.0.0.1", port=port, debug=False)


if __name__ == "__main__":
    main()
