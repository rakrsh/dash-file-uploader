import json
from pathlib import Path
from typing import Literal

import pytest
import yaml
from dash import Dash

from examples.sample_apps import create_sample_app

PROJECT_ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("show_callback", [False, True])
def test_sample_apps_serve_and_create_upload_sessions(
    tmp_path: Path,
    show_callback: bool,
) -> None:
    app = create_sample_app(storage_root=tmp_path, show_callback=show_callback)
    assert isinstance(app, Dash)
    client = app.server.test_client()

    page = client.get("/")
    assert page.status_code == 200
    layout = client.get("/_dash-layout")
    assert layout.status_code == 200
    assert b"Dash file uploader example" in layout.data

    session = client.post(
        "/_dash_file_uploader/sessions",
        json={"files": [{"filename": "sample.txt", "size": 6, "mediaType": "text/plain"}]},
    )
    assert session.status_code == 201
    assert session.get_json()["files"][0]["filename"] == "sample.txt"


@pytest.mark.parametrize(
    ("framework", "dependency", "namespace"),
    [
        ("dbc", "dash_bootstrap_components", "dash_bootstrap_components"),
        ("dmc", "dash_mantine_components", "dash_mantine_components"),
        ("ddk", "dash_design_kit", "dash_design_kit"),
    ],
)
def test_framework_examples_render_uploader(
    tmp_path: Path,
    framework: Literal["dbc", "dmc", "ddk"],
    dependency: str,
    namespace: str,
) -> None:
    pytest.importorskip(dependency)
    app = create_sample_app(
        storage_root=tmp_path,
        show_callback=True,
        ui_framework=framework,
    )
    layout = app.server.test_client().get("/_dash-layout")

    assert layout.status_code == 200
    serialized = json.dumps(layout.get_json())
    assert namespace in serialized
    assert "dash_file_uploader" in serialized
    assert "upload-result" in serialized


def test_multiple_uploaders_have_independent_component_ids(tmp_path: Path) -> None:
    app = create_sample_app(storage_root=tmp_path, multiple_uploaders=True)

    layout = app.server.test_client().get("/_dash-layout")

    assert layout.status_code == 200
    serialized = json.dumps(layout.get_json())
    assert '"id": "uploader"' in serialized
    assert '"id": "images-uploader"' in serialized


def test_container_example_requires_an_explicit_storage_root(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from examples.container_app import create_container_app

    monkeypatch.delenv("DASH_FILE_UPLOADER_STORAGE_ROOT", raising=False)

    with pytest.raises(RuntimeError, match="DASH_FILE_UPLOADER_STORAGE_ROOT"):
        create_container_app()


def test_container_example_uses_the_mounted_storage_root(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from examples.container_app import create_container_app

    monkeypatch.setenv("DASH_FILE_UPLOADER_STORAGE_ROOT", str(tmp_path))
    app = create_container_app()

    assert (tmp_path / "sessions.sqlite3").is_file()
    assert app.server.test_client().get("/").status_code == 200


def test_docker_compose_example_mounts_persistent_local_storage() -> None:
    compose_path = PROJECT_ROOT / "examples" / "docker" / "compose.yaml"
    compose = yaml.safe_load(compose_path.read_text(encoding="utf-8"))
    service = compose["services"]["uploader"]

    assert service["ports"] == ["127.0.0.1:8050:8050"]
    assert service["environment"]["DASH_FILE_UPLOADER_STORAGE_ROOT"] == (
        "/var/lib/dash-file-uploader"
    )
    assert "uploader-data:/var/lib/dash-file-uploader" in service["volumes"]
    assert "uploader-data" in compose["volumes"]


def test_kubernetes_example_is_single_replica_with_persistent_storage() -> None:
    manifest_path = PROJECT_ROOT / "examples" / "kubernetes" / "deployment.yaml"
    resources = {
        resource["kind"]: resource
        for resource in yaml.safe_load_all(manifest_path.read_text(encoding="utf-8"))
    }
    claim = resources["PersistentVolumeClaim"]
    deployment = resources["Deployment"]
    service = resources["Service"]
    pod_spec = deployment["spec"]["template"]["spec"]
    container = pod_spec["containers"][0]

    assert claim["spec"]["accessModes"] == ["ReadWriteOnce"]
    assert deployment["spec"]["replicas"] == 1
    assert (
        pod_spec["volumes"][0]["persistentVolumeClaim"]["claimName"] == (claim["metadata"]["name"])
    )
    assert any(
        item["name"] == "DASH_FILE_UPLOADER_STORAGE_ROOT"
        and item["value"] == "/var/lib/dash-file-uploader"
        for item in container["env"]
    )
    assert container["volumeMounts"][0]["mountPath"] == "/var/lib/dash-file-uploader"
    assert service["spec"]["type"] == "ClusterIP"
