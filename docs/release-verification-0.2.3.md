---
title: Ebb 0.2.3 release verification
description: Public acceptance evidence for the Ebb 0.2.3 software release.
layout: doc
permalink: /release-verification/0.2.3/
---

Evidence collected on 2026-12-13 for [release checklist #1957](https://github.com/velella-sh/ebb/issues/1957). The software release is public. **Acceptance is not complete**: the checks listed under "Blocking or unverified" have no passing evidence yet, and the checklist treats a missing case as blocking.

## Release artifacts

| Surface | Result | Evidence |
| --- | --- | --- |
| Source and tag | `v0.2.3` points to `a1ee32ba0620166be772ef02618a9d753b9d99b3`, the merge of [#2113](https://github.com/velella-sh/ebb/pull/2113). | [Release](https://github.com/velella-sh/ebb/releases/tag/v0.2.3) |
| Publication | The first tag run failed at the OpenSSF Scorecard gate (6.9, minimum 7). [#2114](https://github.com/velella-sh/ebb/pull/2114) scoped the `stale-rules` token and the score became 7.6. A second dispatch published npm; its GitHub release job failed because the npm CDN briefly returned 404 for the tarball. A third dispatch skipped npm and completed the GitHub release and the Conformance asset. | [Gate failure](https://github.com/velella-sh/ebb/actions/runs/49107714186) · [npm publish](https://github.com/velella-sh/ebb/actions/runs/49108952013) · [Recovery](https://github.com/velella-sh/ebb/actions/runs/49110131936) |
| npm and JSR | A clean consumer installed `@velella/ebb@0.2.3`. `npm audit signatures` verified one registry signature and one attestation. JSR serves 0.2.3. | [npm](https://www.npmjs.com/package/@velella/ebb/v/0.2.3) · [JSR](https://jsr.io/@velella/ebb@0.2.3) |
| Tarball identity | The tarball from `npm pack @velella/ebb@0.2.3` and the GitHub release download have the same SHA-256. `gh attestation verify` passed for it. The Conformance bundle verified with the `conformance-recovery/v1` predicate against `refs/heads/main` at `7ad0d25`. | Table below |
| OpenSSF Scorecard | 7.6 for `7ad0d25` (published 2026-12-13T12:21Z), above the minimum of 7. The release commit `a1ee32b` scored 6.9. Code-Review, Maintained and CII-Best-Practices score 0. | [Scorecard API](https://api.securityscorecards.dev/projects/github.com/velella-sh/ebb) |
| Growth | 1 star, 3 forks, 1,470 weekly npm downloads (December 6–12). The December 7 baseline was 1 star and 3 forks. Dependents and integrations were not recorded because `tools/release/growth-snapshot.ts` could not run from this worktree. | |

| GitHub Release asset | SHA-256 |
| --- | --- |
| `velella-ebb-0.2.3.tgz` | `259d1a5e00157d5fbe8aa4b14b1cc467dd6288afb15431894b82236b9c3ddf25` |
| `velella-ebb-0.2.3.tgz.sha256` | `35d8b7ad6842b927390bd7336bdca175a3f81f9907f6505a2b7fb74238c04696` |
| `velella-ebb-0.2.3.tgz.sigstore.json` | `08f79d5d0f7eb82a4b38466c211d3b47edd83210a156688671ebe7edbc7c3f79` |
| `ebb-conformance-0.2.3.tar.gz` | `ed4c0bf20b19645b502aa923a910c24c3d5ed17fcea1ee82bbcc9b1d48b0738c` |
| `ebb-conformance-0.2.3.tar.gz.sha256` | `552b37fef7920210fbaa17e9574855375525426e2ee92b7639dba6d50c98eaa3` |
| `ebb-conformance-0.2.3.tar.gz.sigstore.json` | `3889b61840263ff904f4522d3d9b636481c80e5d96ca9ab989fad2d3a5fef9ed` |
| `size-and-scale-0.2.3.json` | `ea3df084c8e8d6bbd28464abf15dddf1ea81f42fd2ba6caed84a196d84593ef0` |

## Package inventory

The installed `0.2.3` package had 2,944 rules when checked on 2026-12-13. By `provenance.method`: 1,969 imported, 756 manual, 219 upstream. By confidence: 2,195 confirmed (74.56%), 742 likely, 7 tentative. Registry files with the most rules: dotnet 828, npm 324, kubernetes 294, php 270, go 209, database 196, python 187. The `dataVersion` and the automated merge and rollback counts were not recorded.

Recorded `ebb-gates@3` failures across the packed rules: `claim-on-source` 906, `successor-valid` 270, `archive-verified` 249, `no-duplicate` 169, `no-conflict` 142, `range-sane` 67.

## Passing acceptance cases

Run with the installed `check()` and CLI on Node 22.23.1.

| Acceptance | Result |
| --- | --- |
| [#1914](https://github.com/velella-sh/ebb/issues/1914) · gate results | `ebb sources npm.package.request.deprecated` and `sourcesOf()` list every gate result with its reviewer. The gates `claim-on-source`, `no-conflict`, `no-duplicate` and `successor-valid` are recorded as `fail` for this rule. |
| [#1934](https://github.com/velella-sh/ebb/issues/1934) · confidence | `check("pkg:npm/request@2.88.2")` returns `deprecated` with `confidence: tentative` and the sole-publisher reason. The MCP path and the public evidence page were not run. |
| [#1943](https://github.com/velella-sh/ebb/issues/1943), [#1944](https://github.com/velella-sh/ebb/issues/1944), [#1949](https://github.com/velella-sh/ebb/issues/1949) · registries | `check()` returned `deprecated` for `inflight@1.0.6`, NEST `7.17.5`, `symfony/debug@4.4.44`, `golang/protobuf@v1.5.4` and `cargo/failure@0.1.8`, and `end-of-life` for `rsa@4.9`. A Maven case (`spring-core@5.3.0`) returned `ok` with no rule. The coverage JSON files were not compared. |
| [#1950](https://github.com/velella-sh/ebb/issues/1950) · runtime | `check("pkg:generic/nodejs@16.0.0")` returned `end-of-life`. `metrics/vendor-feeds/manual.json` was not compared. |

## Blocking or unverified

| Acceptance | Observation |
| --- | --- |
| [#1935](https://github.com/velella-sh/ebb/issues/1935) · automated weekly importer merge | `importers.yml` has no scheduled run on `main`. No evidence of a pull request merged without a human. |
| [#1954](https://github.com/velella-sh/ebb/issues/1954) · weekly refresh | `reverify.yml` has one successful scheduled run on `main` (2026-12-12). `vendor-drift.yml` has none. `sources.yml` has six scheduled runs, one successful. No transition verdict was checked. |
| [#1925](https://github.com/velella-sh/ebb/issues/1925) · safety net | `accuracy-bench.yml` has no scheduled run on `main`. `data-release.yml` has three scheduled runs, one successful (latest 2026-12-03). The post-merge accuracy benchmark is missing. |
| [#1956](https://github.com/velella-sh/ebb/issues/1956) · declared lifecycle | The declared page and `check()` for a declared purl were not run. |
| [#1908](https://github.com/velella-sh/ebb/issues/1908) · data at scale | `size-and-scale-0.2.3.json` is published. The size limits, scale benchmark and lazy-evidence comparison were not replayed from the installed package. |
| Release criteria | Scorecard on the release commit was below 7. The `main` score is 7.6 only after a follow-up change. Code-Review scores 0, so branch review is not an effective control. |
