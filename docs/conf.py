import os
import shutil
import sys
from pathlib import Path

import tomllib

VERSION_SOURCE_DIR = os.environ.get("SPHINX_MULTIVERSION_SOURCEDIR")
CONFIG_STATIC_DIR = Path(__file__).resolve().parent / "_static"
ROOT = (
    Path(VERSION_SOURCE_DIR).resolve().parent
    if VERSION_SOURCE_DIR
    else Path(__file__).resolve().parents[1]
)
sys.path.insert(0, str(ROOT))

project = "Dash File Uploader"
copyright = "2026, dash-file-uploader contributors"
author = "dash-file-uploader contributors"
release = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"][
    "version"
]

extensions = [
    "sphinx.ext.autodoc",
    "sphinx.ext.intersphinx",
    "sphinx.ext.napoleon",
    "sphinx.ext.viewcode",
    "sphinx_multiversion",
    "sphinx_copybutton",
]

autoclass_content = "class"
autodoc_default_options = {"members": True, "show-inheritance": False}
autodoc_typehints = "description"
intersphinx_mapping = {"python": ("https://docs.python.org/3", None)}
exclude_patterns = ["_build"]

html_theme = "furo"
html_title = "Dash File Uploader"
html_static_path = ["_static"]
html_css_files = ["site.css"]
html_js_files = []

if VERSION_SOURCE_DIR:
    html_css_files.append("version-switcher.css")
    html_js_files.append("version-switcher.js")

smv_tag_whitelist = r"^v?\d+\.\d+\.\d+$"
smv_branch_whitelist = r"^main$"
smv_released_pattern = r"^refs/tags/v?\d+\.\d+\.\d+$"
smv_latest_version = "main"
smv_outputdir_format = "{ref.name}"


def copy_component_assets(app):
    version_static_dir = Path(app.srcdir) / "_static"
    version_static_dir.mkdir(parents=True, exist_ok=True)
    for filename in ("version-switcher.js", "version-switcher.css"):
        source = CONFIG_STATIC_DIR / filename
        destination = version_static_dir / filename
        if not source.is_file():
            raise FileNotFoundError(f"Documentation asset missing at {source}.")
        if source.resolve() != destination.resolve():
            shutil.copy2(source, destination)


def setup(app):
    app.connect("builder-inited", copy_component_assets)
    return {"parallel_read_safe": True, "parallel_write_safe": True}
