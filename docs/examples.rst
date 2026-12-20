Examples
========

Runnable Dash apps
------------------

The repository includes several small apps that exercise different integration
and deployment scenarios:

* ``examples/basic_app.py`` — minimal Dash layout and upload configuration.
* ``examples/callback_app.py`` — callback output using confirmed completion
  references; this is also the Cypress sample app.
* ``examples/dbc_app.py`` — uploader inside a Dash Bootstrap Components card.
* ``examples/dmc_app.py`` — uploader inside a Dash Mantine Components provider
  and paper.
* ``examples/ddk_app.py`` — uploader inside Dash Enterprise Design Kit layout
  components.
* ``examples/multi_uploader_app.py`` — two independently identified uploader
  components with different browser-side limits and file filters.

Run the basic examples from the repository root:

.. code-block:: console

   uv run python -m examples.basic_app
   uv run python -m examples.callback_app
   uv run python -m examples.multi_uploader_app

Install the optional public UI-framework dependencies to run DBC and DMC:

.. code-block:: console

   uv sync --group examples
   uv run --group examples python -m examples.dbc_app
   uv run --group examples python -m examples.dmc_app

The uploader package itself does not depend on DBC, DMC, or DDK. DDK is
available through licensed Dash Enterprise environments and is not included in
the public ``examples`` dependency group:

.. code-block:: console

   python -m examples.ddk_app

All sample apps use a fixed development-only principal so they can be run
without an authentication system. Do not expose them to untrusted users. Replace
the sample authorizer with the host application's trusted identity and
authorization policy before deployment.

The two limits in ``multi_uploader_app.py`` are client-side UI restrictions.
The configured server-side limits still apply to every uploader and must be
used for enforcement.

Docker Compose
--------------

The Docker example builds the package into a non-root image, serves it with
Gunicorn, binds the web port to localhost, and mounts persistent storage:

.. code-block:: console

   docker compose -f examples/docker/compose.yaml up --build --wait

Open ``http://127.0.0.1:8050``. Stop the app with:

.. code-block:: console

   docker compose -f examples/docker/compose.yaml down

The named volume persists across normal ``down``/``up`` cycles. The example
uses the same development-only authorizer as the Python apps; do not make this
service publicly reachable without replacing it and adding the host
application's authentication and CSRF protections.

Kubernetes
----------

``examples/kubernetes/deployment.yaml`` includes a persistent volume claim, a
single-replica Deployment, and an internal ClusterIP Service. Build the image
for a local cluster, or push it to a registry and update the manifest's image:

.. code-block:: console

   docker build -f examples/docker/Dockerfile -t dash-file-uploader:examples .
   # For kind:
   kind load docker-image dash-file-uploader:examples
   # Or for minikube:
   minikube image load dash-file-uploader:examples
   kubectl apply -f examples/kubernetes/deployment.yaml
   kubectl port-forward service/dash-file-uploader 8050:80

Open ``http://127.0.0.1:8050``. The Deployment intentionally uses one replica
and a ``Recreate`` strategy so two application instances do not concurrently
use this SQLite/local-filesystem profile. Do not increase ``replicas`` or add
an HPA. Select a persistent volume implementation that supports the required
SQLite locking and filesystem semantics; do not use NFS/SMB. The Service is
internal and no Ingress is included. Add trusted authentication, authorization,
CSRF protection, and TLS before exposing an application.

Basic upload layout
-------------------

After configuring the app-scoped API with a trusted authorizer as shown in the
usage guide, add the component to the layout:

.. code-block:: python

   from dash import html
   import dash_file_uploader

   app.layout = html.Div([
       dash_file_uploader.FileUploader(
           id="uploader",
           maxFileSize=10 * 1024 * 1024,
           maxFiles=3,
       )
   ])

The picker accepts any file type by default. ``acceptedFileTypes`` is an
optional browser-side filter, not server-side validation.
