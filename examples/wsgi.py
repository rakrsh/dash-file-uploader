"""WSGI entry point for the Docker and Kubernetes examples."""

from examples.container_app import create_container_app

app = create_container_app()
