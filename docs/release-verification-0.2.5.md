---
title: Ebb 0.2.5 release verification
description: Published package checks, signed conformance files and the outstanding lifecycle data verification.
layout: doc
permalink: /release-verification/0.2.5/
---

Ebb 0.2.5 was published on 19 December 2026. The software checks passed. The combined release report remains unsigned because the latest separate data release lacks original build provenance.

## Published software

The [release workflow](https://github.com/velella-sh/ebb/actions/runs/50486995571) published [GitHub v0.2.5](https://github.com/velella-sh/ebb/releases/tag/v0.2.5) and [JSR 0.2.5](https://jsr.io/@velella/ebb@0.2.5) from [3bd1f205](https://github.com/velella-sh/ebb/commit/3bd1f2050f1f6c4ecf33bd7932a7009c2066dc0d). The [initial run](https://github.com/velella-sh/ebb/actions/runs/50485643530) had already published [npm 0.2.5](https://www.npmjs.com/package/@velella/ebb/v/0.2.5) before JSR rejected the bot account.

All 11 [clean-directory checks](https://github.com/velella-sh/ebb/actions/runs/50487876723/attempts/2) passed, including installation, acceptance tests, npm signatures, GitHub attestation verification and byte comparison. The external Action check also passed. The npm and GitHub tarballs share SHA-256 `33f02fc3e9e58704717b2ebb5254e358132c0e9d233c98837f3b6214cb7908ad`.

The [recovery run](https://github.com/velella-sh/ebb/actions/runs/50490075209) retrieved the conformance archive tested by the release workflow, verified the tag and commit, and attached the archive, checksum and both attestations. The [evidence job](https://github.com/velella-sh/ebb/actions/runs/50487876723/attempts/2) verified all five signed software assets.

## Scorecard and lifecycle data

The [post-release Scorecard snapshot](https://github.com/velella-sh/ebb/blob/main/metrics/scorecard/after-0.2.5.json) scored 7.8 on commit `5f37a3e7` at 12:56:50 UTC. It records OpenSSF's reasons for all six checks below 10. The snapshot predates the archive recovery.

The signatures on [data-v2026.12.04](https://github.com/velella-sh/ebb/releases/tag/data-v2026.12.04) verified, but that release did not publish original build provenance. The [next data release attempt](https://github.com/velella-sh/ebb/actions/runs/50481756168) stopped at the evidence and canary checks. Once a data release with verified provenance is available, rerun the evidence job for v0.2.5 to generate the signed report.
