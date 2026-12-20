"""Run the multiple-uploader example: ``uv run python -m examples.multi_uploader_app``."""

from examples.sample_apps import create_sample_app

app = create_sample_app(multiple_uploaders=True)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8055, debug=False)
