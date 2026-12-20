# 0.1.0 stable release checklist

This release-preparation change promotes package metadata to `0.1.0`. Merge it
to `main` only after its CI checks pass. Do not create the `v0.1.0` release
until the remaining repository-setting, product-validation, and security gates
below are resolved or explicitly accepted. The package has not been published,
and no stable release tag exists yet.

## Repository settings

- [ ] Enable GitHub private vulnerability reporting (currently disabled).
- [ ] Configure trusted publishing/OIDC and confirm `dash-file-uploader`
  package ownership.
- [ ] Require the appropriate CI checks on pull requests to `main` (none are
  currently required by branch protection).
- [ ] After all gates pass, create `v0.1.0` from the reviewed commit on `main`.

## Verified automated gates on current `main`

- [x] Latest main CI and documentation workflows passed.
- [x] Python quality checks passed on Linux and Windows for Python 3.11–3.15.
- [x] Python 3.10 runtime smoke tests passed on Linux and Windows.
- [x] Frontend checks passed on Node 22, 24, and 26 on Linux and Windows.
- [x] Cypress and Playwright browser tests passed.
- [x] Dash compatibility tests passed for Dash 3.0.0, 4.0.0, and 4.5.2 on Linux and Windows.
- [x] Example integration and container smoke tests passed.
- [x] Sphinx documentation built with warnings treated as errors.
- [x] Wheel and source distribution built; clean-environment installation and import checks passed.
- [x] `pnpm audit` reported no known JavaScript dependency vulnerabilities.
- [x] Local `pip-audit` found no vulnerable installed Python dependencies; it
  cannot audit this unpublished package.
- [ ] Confirm this release-preparation PR passes CI before merging.

## Remaining product and security validation

- [ ] Exercise the release in representative Dash applications beyond the
  repository samples.
- [ ] Complete an independent security review of the release scope.
- [ ] Benchmark uploads at the documented maximum file size and policy limits.
- [ ] Verify a test-registry publishing workflow before publishing to PyPI.
- [ ] After merging the lockfile update, confirm GitHub closes the 47 open
  Python Dependabot alerts on `main` (3 high, 17 moderate, 27 low). They are
  from vulnerable `filelock` and `soupsieve` versions selected for older
  Python markers in the previous lockfile.

## Stable release publication

- [x] Promote the Python package and generated component metadata to `0.1.0`.
- [x] Add final `0.1.0` release notes; retain known limitations in the changelog.
- [ ] Confirm all remaining release gates before creating the stable release.
- [ ] Verify the release commit is on `main`, the `v0.1.0` tag matches package metadata, and the release workflow passes.
- [ ] After the stable tag is published, verify GitHub Pages serves `/v0.1.0/` and lists it in `versions.json`.
