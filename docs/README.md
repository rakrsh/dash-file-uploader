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

Use `pnpm docs:build` to generate the versioned site for deployment. The
single-version command is useful for local preview and pull-request validation.
The development site is written to `docs/_build/html`. `pnpm docs:build`
creates a `dev/` edition from `main` and a `vX.Y.Z/` edition for each stable
semantic-version tag; prerelease tags are excluded. The site root redirects to
`dev/`, and the sidebar version menu links to each generated edition. A stable
versioned URL is published only after the corresponding stable tag exists.
