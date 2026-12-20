# 0.1.0 stable release checklist

Current package version is `0.1.0b1`; no stable release tag exists yet. The
latest main CI and documentation workflows passed, but stable release remains
blocked by the open verification and release-preparation items below. The
current local release-preparation changes have not yet run in GitHub CI.

## Repository automation

- [ ] Verify GitHub private vulnerability reporting is enabled.
- [ ] Verify trusted publishing/OIDC is configured for the package registry.
- [ ] Verify branch protection requires the appropriate CI checks before merge.
- [ ] Confirm `dash-file-uploader` package ownership by `rakrsh`.
- [ ] After all gates pass, create `v0.1.0` from a reviewed commit on `main`.

## Verified automated gates

- [x] Latest main CI passed Python quality checks on Linux and Windows for Python 3.11–3.15.
- [x] Python 3.10 runtime smoke tests passed on Linux and Windows.
- [x] Frontend checks passed on Node 22 and Node 24, including build and generated-artifact drift checks.
- [x] Latest main CI passed Cypress integration and Playwright browser tests.
- [x] Local Cypress suite passed all 6 tests after changing the cancellation test to delay a stubbed chunk response instead of intercepting an upstream response.
- [x] Dash compatibility tests passed for Dash 3.0.0, 4.0.0, and 4.5.2.
- [x] Example integration and container smoke tests passed.
- [x] Sphinx documentation built with warnings treated as errors.
- [x] Wheel and source distribution built; the wheel installed and passed an import smoke test.
- [x] Locally installed the source distribution into a clean Python 3.12 environment and passed an import smoke test.
- [x] Node and Python dependency audits reported no known vulnerabilities. `pip-audit` skips the unpublished local package because it is not available on PyPI; dependency audits are not an independent code security review.

## Remaining product and security validation

- [ ] Exercise the beta in representative Dash applications beyond the repository samples.
- [ ] Complete an independent security review of the beta scope.
- [ ] Benchmark uploads at the documented maximum file size and policy limits; these benchmarks are not yet completed.
- [ ] Confirm the expanded frontend, example-integration, and Dash-compatibility matrices pass on both Windows and Linux in GitHub CI.
- [ ] Confirm the updated Cypress cancellation test passes on supported Node 22 and Node 24 CI runners.
- [ ] Confirm the new CI source-distribution install gate passes on GitHub Actions.

## Stable release artifact

- [x] Current prerelease version is aligned as `0.1.0b1` across package metadata, generated bindings, and the lockfile.
- [ ] Keep the prerelease version until the remaining validation and external release gates are complete.
- [ ] Promote all version sources to `0.1.0`, regenerate bindings, and verify generated artifacts are committed.
- [ ] Add final `0.1.0` release notes and review known limitations in the changelog and migration guide.
- [ ] Verify the release commit is on `main`, the `v0.1.0` tag matches package metadata, and the release workflow passes.
- [ ] Verify the package registry test release succeeds before publishing the stable release.
- [ ] After the stable tag is published, verify GitHub Pages serves `/v0.1.0/` and lists it in `versions.json`.
