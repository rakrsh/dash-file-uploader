# Documentation

The documentation site is built with Sphinx and Furo. It contains the Python
API reference, generated component prop reference, usage guide, examples,
migration guide, and deployment information.

From the repository root:

```powershell
uv sync --locked --group dev --group docs
pnpm install --frozen-lockfile
pnpm build
pnpm docs:build:single
```

The development site is written to `docs/_build/html`. Versioned builds require
repository tags and are published from `main` and stable semantic-version tags.
