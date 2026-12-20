"""Run in a licensed Dash Enterprise environment: ``python -m examples.ddk_app``."""

from examples.sample_apps import create_sample_app

app = create_sample_app(ui_framework="ddk")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8054, debug=False)
