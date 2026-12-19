# 0.1.0 beta release checklist

## Repository automation

- [ ] GitHub private vulnerability reporting is enabled.
- [ ] Trusted publishing/OIDC is configured for the package registry.
- [ ] Branch protection requires CI before merge.
- [ ] Main and release tags point to reviewed commits.
- [ ] The package name `dash-file-uploader` is owned by `rakrsh`.

## Automated gates

- [x] Python unit and HTTP integration tests pass.
- [x] Frontend unit tests pass.
- [x] Chromium, Firefox, and WebKit Playwright smoke tests pass locally.
- [x] Browser reload restores a selected file in Chromium.
- [x] Python 3.11–3.14 matrix is configured.
- [x] Dash 3.0, 4.0, and 4.5 compatibility matrix is configured.
- [x] Node 22 and 24 matrix is configured.
- [x] Wheel and source distribution build successfully.
- [ ] The beta is exercised in representative Dash applications.
- [ ] Independent security review is completed for the beta scope.

## Release artifact

- [ ] Version is `0.1.0b1` across package metadata and generated bindings.
- [ ] Changelog and migration guide describe known limitations.
- [ ] Clean wheel/sdist install and import smoke test pass.
- [ ] Generated artifacts are committed and CI drift checks pass.
- [ ] PyPI/registry test release succeeds before public beta publication.
