# FocusFlow Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## 1. Scope & Eligibility

- **Repository:** [Abhi0049k/TodoApp](https://github.com/Abhi0049k/TodoApp)
- **License:** [MIT License](../LICENSE) (OSI-approved open-source license, no dual-licensing or proprietary blobs)
- **Signed Artifacts:** Windows NSIS installer (`FocusFlow-Setup-*.exe`) built directly from source on GitHub-hosted runners.

## 2. Team Roles & Responsibilities

- **Committers:** Maintainers with write access to `Abhi0049k/TodoApp` who author and review source code changes.
- **Reviewers:** Repository maintainer (`Abhi0049k`) who reviews pull requests and release tag diffs before builds are triggered.
- **Approvers:** Repository owner (`Abhi0049k`) who authorizes release tags (`v*`) and approves SignPath signing requests for public distribution.

## 3. Build Provenance & Security Controls

1. All release installers are compiled exclusively on official **GitHub Actions** hosted runners (`windows-latest`) using [.github/workflows/release.yml](../.github/workflows/release.yml).
2. Unsigned artifacts are passed directly from `actions/upload-artifact` to `signpath/github-action-submit-signing-request` using SignPath's Trusted Build System verification.
3. No API keys, signing keys, or user credentials are bundled into release binaries.

## 4. Privacy Policy

FocusFlow is a local-first application that collects no telemetry, shows no advertisements, and keeps user task data on the user's device unless optional sync/AI integrations are explicitly configured by the user.

- **Public Privacy Policy:** [https://site-ten-pearl-97.vercel.app/privacy](https://site-ten-pearl-97.vercel.app/privacy)
- **Data Deletion Policy:** [https://site-ten-pearl-97.vercel.app/data-deletion](https://site-ten-pearl-97.vercel.app/data-deletion)
