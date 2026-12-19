"""Run the callback example: ``uv run python examples/callback_app.py``."""

from examples.sample_apps import create_sample_app

app = create_sample_app(show_callback=True)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8051, debug=False)
