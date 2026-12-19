"""Run the basic uploader example: ``uv run python examples/basic_app.py``."""

from examples.sample_apps import create_sample_app

app = create_sample_app()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8050, debug=False)
