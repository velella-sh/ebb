---
title: OpenSSF Scorecard and release trust
description: Published Scorecard results, workflow check evidence and outstanding release-trust work.
layout: doc
permalink: /scorecard/
---

The [release-trust roadmap](https://github.com/velella-sh/ebb/issues/669) sets a release target of 7. It recorded a score of **5** for `862a418` on 26 November 2026. The [corresponding workflow run](https://github.com/velella-sh/ebb/actions/runs/45801274882) retains a branch-protection SARIF result. The public API serves the latest run, so the check-by-check baseline below comes from the later response.

As of 19 December 2026, `main` requires a pull request and passing status checks with zero required approvals. The [owner deferred mandatory approval](https://github.com/velella-sh/ebb/issues/722#issuecomment-7371561997) pending a separate identity for agent submissions. The overall score can exceed 7 while independent review remains outstanding.

The weekly watcher records the [OpenSSF API response](https://api.securityscorecards.dev/projects/github.com/velella-sh/ebb) in `metrics/scorecard/latest.json`. A dash means the engine could not score the check. The release workflow requires a public score of at least 7 and a report published in the past seven days.

<!-- scorecard-table:start -->
Score **8** for `4172013`, published `2026-12-21T17:12:14Z`.

| Check | Score |
| --- | ---: |
| Binary-Artifacts | 10 |
| Branch-Protection | 3 |
| CI-Tests | 10 |
| CII-Best-Practices | 5 |
| Code-Review | 0 |
| Contributors | 10 |
| Dangerous-Workflow | 10 |
| Dependency-Update-Tool | 10 |
| Fuzzing | 10 |
| License | 10 |
| Maintained | 0 |
| Packaging | 10 |
| Pinned-Dependencies | 10 |
| SAST | 10 |
| Security-Policy | 10 |
| Signed-Releases | 10 |
| Token-Permissions | 10 |
| Vulnerabilities | 10 |
<!-- scorecard-table:end -->

## Ebb 0.2.5 reached 8

The [14 December baseline](https://github.com/velella-sh/ebb/blob/main/metrics/scorecard/baseline-0.2.5.json) scored **7.6**. The pre-release scan of [a46de6d](https://github.com/velella-sh/ebb/commit/a46de6dff5224eaf0449971d9e5214991392cdd7) on 19 December 2026 scored **7.8**. The [post-release scan](https://github.com/velella-sh/ebb/blob/main/metrics/scorecard/after-0.2.5.json) reached **8.0** at 14:08:57 UTC on 19 December. Scorecard found signatures and provenance for all five sampled releases. Both Signed-Releases and SAST reached 10. The four remaining checks below 10 were as follows.

| Check | Score | Evidence on 19 December |
| --- | ---: | --- |
| Maintained | 0 | The repository was less than 90 days old. |
| Code-Review | 0 | Scorecard found independent approval on 0 of 24 sampled changesets. |
| Branch-Protection | 3 | The [main ruleset](https://github.com/velella-sh/ebb/rules/28593791) requires a status check. Approvers, code owner review, stale review dismissal, last-push approval and an up-to-date branch were optional. [#722](https://github.com/velella-sh/ebb/issues/722) tracks review policy. |
| CII-Best-Practices | 5 | Ebb earned the [Passing badge](https://www.bestpractices.dev/en/projects/18385/passing) on 19 December. Scorecard awards more points for higher badge levels. |

See the [release verification](https://github.com/velella-sh/ebb/blob/main/records/release-verification-0.2.5.md) for the signed assets and data rebuild. The [public Scorecard](https://scorecard.dev/viewer/?uri=github.com/velella-sh/ebb) changes with each scan.

## Verify the candidate's file-based checks

From a checkout of this change, run OpenSSF [Scorecard v5.7.0](https://github.com/ossf/scorecard/releases/tag/v5.7.0):

```bash
scorecard --local . --show-details --checks=Dangerous-Workflow,Packaging,Pinned-Dependencies,SAST,Security-Policy,Token-Permissions
```

The local scan measures repository files. The published workflow uses GitHub's protected result-publication context on `main`. Use its commit and timestamp when comparing the [public result](https://api.securityscorecards.dev/projects/github.com/velella-sh/ebb).

The 19 December 2026 scan of `9c031ae` flagged eight npm commands and the Renovate Dockerfile. Consumer checks now use `npm ci` with a SHA-512 lock derived from the packed candidate. For the registry check the published integrity must also match those bytes. The Dockerfile pins the Python image digest. Renovate tests extract the tag for a local lookup without building or pulling the image.

The scanner integration and Trivy plugin release workflows verify the exact upstream archive against a checked-in SHA-256 digest before extraction. Derive updated pins from the checksums published with the [Trivy release](https://github.com/aquasecurity/trivy/releases/tag/v0.77.0) and the [Grype release](https://github.com/anchore/grype/releases/tag/v0.87.0). The README badge threshold remains in [#796](https://github.com/velella-sh/ebb/issues/796).

## npm advisories

On 28 November 2026, `npm audit` detected one transitively affected dependency path: the dev-only Cloudflare test emulator `miniflare@4.20260730.0` pins `sharp@0.35.2`. The advisory for bundled libheif is fixed in `0.35.4` and the one for bundled librsvg in `0.35.5`. [libheif advisory](https://github.com/lovell/sharp/security/advisories/GHSA-rgj7-g3m4-5g8c) · [librsvg advisory](https://github.com/lovell/sharp/security/advisories/GHSA-wq5f-xc86-pv6w)

On 3 December 2026, the latest stable Miniflare still pinned `sharp@0.35.2` and `ws@8.21.0`. The [ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) lists `8.23.0` as the first patched 8.x release. Ebb overrides these two dependencies only under Miniflare, resolving `sharp@0.35.5` and `ws@8.23.1`. After `npm ci`, `npm audit` reported zero advisories in the npm install tree. Recheck the overrides when stable Miniflare depends on patched versions. Scorecard separately reports OSV findings across the repository. [#796](https://github.com/velella-sh/ebb/issues/796)

### Findings on 19 December 2026

The [public result](https://api.securityscorecards.dev/projects/github.com/velella-sh/ebb) for `9c031ae` scored 7.0. OSV-Scanner v2.7.1 reproduced all 11 advisories. The recursive scan returned no remaining findings after these changes.

| Source | Resolution | Advisory IDs |
| --- | --- | --- |
| `django@2.2.0` in `examples/cyclonedx/bom.json` | Documented individually in the non-shipped example directory | `GHSA-76g2-x83x-73r7`, `GHSA-7cqx-w4gp-37v7`, `GHSA-c37w-4pqp-2hm7`, `GHSA-mxcg-2f2x-4q92`, `GHSA-rpcg-ffqj-qpjw`, `GHSA-x869-hccf-fv7r` |
| `qs@6.15.1` in `package-lock.json` | Updated to 6.17.2 under typed-rest-client | `GHSA-4mjr-xmp4-gh2g`, `GHSA-6pq8-jhm2-2vcw`, `GHSA-q8mj-m7cp-5q26`, `GHSA-x5fp-wj9c-mxmx` |
| `semver@7.7.4` in `package-lock.json` | Resolved API Extractor and Rush Stack to 7.8.6 | `GHSA-rfgr-cjwv-66j6` |

### Published finding sources

Scorecard v5.7.0 uses OSV-Scanner v2.7.1. The published 6.2 result for `3a48ff6`, dated 5 December 2026 UTC, reported 44 advisory groups. The pinned scanner mapped all 44 to the CycloneDX example SBOM. The recursive scan found zero advisory groups in the root npm lockfile. [OpenSSF result](https://api.securityscorecards.dev/projects/github.com/velella-sh/ebb) · [Scanner version](https://github.com/ossf/scorecard/blob/v5.7.0/go.mod)

| Source | Package | Groups | Published advisory IDs |
| --- | --- | ---: | --- |
| `examples/cyclonedx/bom.json` | `django@2.2.0` | 43 | [GHSA-3h9f-r86x-qvjx](https://osv.dev/GHSA-3h9f-r86x-qvjx), [GHSA-6w2r-r2m5-xq5w](https://osv.dev/GHSA-6w2r-r2m5-xq5w), [GHSA-7xr5-9hcq-chf9](https://osv.dev/GHSA-7xr5-9hcq-chf9), [GHSA-8cjm-8mp7-r2xf](https://osv.dev/GHSA-8cjm-8mp7-r2xf), [GHSA-8qcx-xf44-272x](https://osv.dev/GHSA-8qcx-xf44-272x), [GHSA-8x94-hmjh-97hq](https://osv.dev/GHSA-8x94-hmjh-97hq), [GHSA-923m-gv2p-w5qp](https://osv.dev/GHSA-923m-gv2p-w5qp), [GHSA-crhf-3pfg-w68w](https://osv.dev/GHSA-crhf-3pfg-w68w), [GHSA-frmv-pr5f-9mcr](https://osv.dev/GHSA-frmv-pr5f-9mcr), [GHSA-h7pc-vwp9-298g](https://osv.dev/GHSA-h7pc-vwp9-298g), [GHSA-qw25-v68c-qjf3](https://osv.dev/GHSA-qw25-v68c-qjf3), [PYSEC-2019-10](https://osv.dev/PYSEC-2019-10), [PYSEC-2019-11](https://osv.dev/PYSEC-2019-11), [PYSEC-2019-12](https://osv.dev/PYSEC-2019-12), [PYSEC-2019-13](https://osv.dev/PYSEC-2019-13), [PYSEC-2019-14](https://osv.dev/PYSEC-2019-14), [PYSEC-2019-15](https://osv.dev/PYSEC-2019-15), [PYSEC-2019-16](https://osv.dev/PYSEC-2019-16), [PYSEC-2019-79](https://osv.dev/PYSEC-2019-79), [PYSEC-2020-31](https://osv.dev/PYSEC-2020-31), [PYSEC-2020-32](https://osv.dev/PYSEC-2020-32), [PYSEC-2020-33](https://osv.dev/PYSEC-2020-33), [PYSEC-2020-34](https://osv.dev/PYSEC-2020-34), [PYSEC-2020-35](https://osv.dev/PYSEC-2020-35), [PYSEC-2020-36](https://osv.dev/PYSEC-2020-36), [PYSEC-2021-439](https://osv.dev/PYSEC-2021-439), [PYSEC-2021-6](https://osv.dev/PYSEC-2021-6), [PYSEC-2021-7](https://osv.dev/PYSEC-2021-7), [PYSEC-2021-8](https://osv.dev/PYSEC-2021-8), [PYSEC-2021-9](https://osv.dev/PYSEC-2021-9), [PYSEC-2021-98](https://osv.dev/PYSEC-2021-98), [PYSEC-2021-99](https://osv.dev/PYSEC-2021-99), [PYSEC-2022-1](https://osv.dev/PYSEC-2022-1), [PYSEC-2022-19](https://osv.dev/PYSEC-2022-19), [PYSEC-2022-190](https://osv.dev/PYSEC-2022-190), [PYSEC-2022-191](https://osv.dev/PYSEC-2022-191), [PYSEC-2022-2](https://osv.dev/PYSEC-2022-2), [PYSEC-2022-20](https://osv.dev/PYSEC-2022-20), [PYSEC-2022-3](https://osv.dev/PYSEC-2022-3), [PYSEC-2026-1297](https://osv.dev/PYSEC-2026-1297), [PYSEC-2026-3717](https://osv.dev/PYSEC-2026-3717), [PYSEC-2026-4035](https://osv.dev/PYSEC-2026-4035), [PYSEC-2026-628](https://osv.dev/PYSEC-2026-628) |
| `examples/cyclonedx/bom.json` | `request@2.88.2` | 1 | [GHSA-p8p7-x288-28g6](https://osv.dev/GHSA-p8p7-x288-28g6) |

The scanner groups 76 advisory records into those 44 groups by their aliases. The example directory's `osv-scanner.toml` applies only beside the sample SBOM. The test checks each exclusion against that SBOM and rejects exceptions for packages in the root lockfile. Run the pinned inventory without exclusions against a checkout of `3a48ff6` to reproduce the mapping.

```bash
tools/scorecard/osv-findings.ts --output-file findings.json
```

The 6.8 result for `a8414e5` reported 23 advisory IDs. The pinned scanner traced them to the Renovate end-to-end runner lockfile. The runner keeps Renovate 45.15.3 and resolves the affected copies to glob 14.0.6, minimatch 11.0.9 and tar 8.0.2. After [the lockfile fix](https://github.com/velella-sh/ebb/pull/1711) landed, the [hosted Scorecard run](https://github.com/velella-sh/ebb/actions/runs/47549905612) published 7.5 for `471bdaf` with Vulnerabilities at 10.

## Verify the December cutoff report signatures

The signature audit checks published release assets against their workflow identities. The [December cutoff signing workflow](https://github.com/velella-sh/ebb/actions/workflows/sign-release-assets.yml) checks the three original asset IDs and SHA-256 digests on `cutoff-2026-12-04`, then verifies the report's checksum list. Its manual append option adds missing `.sigstore.json` files. A repeat verifies signatures already attached to the release.

## Record release metrics

```bash
npm run build
node dist/tools/release/growth-snapshot.js --stdout
node dist/tools/release/growth-snapshot.js
```

The final command appends a dated entry to [`metrics/growth/releases.json`](https://github.com/velella-sh/ebb/blob/main/metrics/growth/releases.json). Counts come from the public GitHub repository and dependency graph, npm's package and downloads endpoints, and the [documented integrations list](https://github.com/velella-sh/ebb/blob/main/metrics/growth/integrations.json). GitHub's count is approximate. npm's public package response currently omits a dependents count, so the corresponding value is `null`. A missing metric and an observed zero are distinct. The 26 November baseline uses the figures in [#686](https://github.com/velella-sh/ebb/issues/686). Subsequent entries record the time observed, and can be captured after a release without a personal token.
