# 0.1.0 release record

Version `0.1.0` was published on 2026-12-20 from main commit
`6ef561d4b88426fe6d130f794b8f9ac41cc197f0`.

## Verified release outcomes

- [x] The merge commit is on `main`; tag `v0.1.0` matches the package version.
- [x] The release workflow passed its quality gates, built the wheel and source
  distribution, and published to PyPI using trusted publishing.
- [x] A clean environment installed `dash-file-uploader==0.1.0` from PyPI and
  imported the package successfully.
- [x] The GitHub release includes both distribution files.
- [x] The versioned docs are available at
  [`/v0.1.0/`](https://rakrsh.github.io/dash-file-uploader/v0.1.0/), and
  `versions.json` lists `v0.1.0`.
- [x] Post-merge CI and documentation workflows passed.
- [x] GitHub reports zero open Dependabot alerts after the lockfile update.
- [x] `pnpm audit` and `pip-audit` report no known dependency vulnerabilities.

## Post-release hardening

These items remain follow-ups; known product limitations are documented in
[CHANGELOG.md](CHANGELOG.md).

- [ ] Enable GitHub private vulnerability reporting.
- [ ] Require the appropriate CI checks on pull requests to `main`.
- [ ] Exercise the release in representative Dash applications beyond the
  repository samples.
- [ ] Complete an independent security review of the release scope.
- [ ] Benchmark uploads at the documented maximum file size and policy limits.
- [ ] Run a test-registry publishing workflow before the next PyPI release.
