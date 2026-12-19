---
title: Ebb 0.2.5 release verification
description: Published package checks, release attestations, Scorecard and a byte-for-byte data rebuild.
layout: doc
permalink: /release-verification/0.2.5/
---

Ebb 0.2.5 was published on 19 December 2026. The published npm package and all five software assets verified. A clean rebuild reproduced the separately attested data bundle byte for byte.

## Published software

The [release workflow](https://github.com/velella-sh/ebb/actions/runs/50486995571) published [GitHub v0.2.5](https://github.com/velella-sh/ebb/releases/tag/v0.2.5) and [JSR 0.2.5](https://jsr.io/@velella/ebb@0.2.5) from [3bd1f205](https://github.com/velella-sh/ebb/commit/3bd1f2050f1f6c4ecf33bd7932a7009c2066dc0d). The [initial run](https://github.com/velella-sh/ebb/actions/runs/50485643530) had already published [npm 0.2.5](https://www.npmjs.com/package/@velella/ebb/v/0.2.5) before JSR rejected the bot account.

All 11 [clean-directory checks](https://github.com/velella-sh/ebb/actions/runs/50487876723/attempts/2) passed, including installation, acceptance tests, npm signatures, GitHub attestation verification and byte comparison. The external Action check also passed. The npm and GitHub tarballs share SHA-256 `33f02fc3e9e58704717b2ebb5254e358132c0e9d233c98837f3b6214cb7908ad`.

The [recovery run](https://github.com/velella-sh/ebb/actions/runs/50490075209) retrieved the conformance archive tested by the release workflow, verified the tag and commit, and attached the archive, checksum and both attestations. The [evidence job](https://github.com/velella-sh/ebb/actions/runs/50487876723/attempts/2) verified all five signed software assets.

A separate [clean checkout of the tag](https://github.com/velella-sh/ebb/blob/main/metrics/scorecard/verification-0.2.5.json) passed all 11 published-package checks after the data release. The readiness report deferred the still-open supply-chain epic, so its acceptance suite ran separately. All 85 reproducibility, Scorecard and release workflow tests passed. This record documents independent verification. It carries no combined release-report signature.

## Lifecycle data

The [data release workflow](https://github.com/velella-sh/ebb/actions/runs/50495492990) published [data-v2026.12.19](https://github.com/velella-sh/ebb/releases/tag/data-v2026.12.19) from [d09e99d0](https://github.com/velella-sh/ebb/commit/d09e99d0a1d2e70011839f57a0ca17ca063bdf2c). It verified the signatures and provenance before publication. The published reader installed and verified sequence 4 in a clean environment.

The [independent rebuild](verify.md#verify-provenance-and-rebuild-an-attested-data-bundle) used Node 24, the tagged checkout and the sequence from the verified manifest. GitHub CLI verified the bundle against the data release workflow and source digest. The rebuilt and published JSON files both had SHA-256 `1681bc713e502010b21fd40c19373225d44b6cf3e0b799e0e3d46118ea3a5879`. The byte comparison passed.

## Scorecard

The [post-release snapshot](https://github.com/velella-sh/ebb/blob/main/metrics/scorecard/after-0.2.5.json) scored **8.0** on `3ba2fb6f` at 14:08:57 UTC. [Four checks](scorecard.md) scored below 10. Signed-Releases scored 10 across the new data release and software versions 0.2.2 through 0.2.5.

For 0.2.2 through 0.2.4 the detached in-toto files contain the original signed envelopes from the verified npm tarball attestations. The downloaded tarballs matched npm. The first two workflows ran from main and checked out their release tags. The 0.2.4 workflow ran on its tag. This evidence covers those packages only. Historical auxiliary assets without build attestations remain outside that claim.
