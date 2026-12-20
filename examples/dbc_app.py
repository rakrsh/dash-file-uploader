"""Run the Bootstrap example: ``uv run --group examples python -m examples.dbc_app``."""

from examples.sample_apps import create_sample_app

app = create_sample_app(ui_framework="dbc")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8052, debug=False)
