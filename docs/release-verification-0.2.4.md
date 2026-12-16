---
title: Ebb 0.2.4 release verification
description: Public acceptance evidence for the Ebb 0.2.4 software release.
layout: doc
permalink: /release-verification/0.2.4/
---

Evidence collected on 2026-12-16 for [#2105](https://github.com/velella-sh/ebb/issues/2105). **Published; acceptance incomplete.** Several required scenarios either fail on the published version or lack passing evidence. No approved deferral was identified.

## Build and publication

- `v0.2.4` resolves to `6ec2f5d77f5cc672416b22481802a6d461d9b7df`. The [release run](https://github.com/velella-sh/ebb/actions/runs/49164708520) passed `npm run check`, selected exact-tarball consumer tests, npm publication and the conformance asset job. The [Node 24 check on main](https://github.com/velella-sh/ebb/actions/runs/49882808574/job/153722695585) also passed. The release-time OpenSSF Scorecard gate reported **7.6** for the tagged commit (minimum **7**). The [tagged Quickstart cold timing run](https://github.com/velella-sh/ebb/actions/runs/49164708508) failed.
- A clean Node 22.23.1 consumer installed [npm 0.2.4](https://www.npmjs.com/package/@velella/ebb/v/0.2.4). The `npm pack` download was byte-identical to the [GitHub release](https://github.com/velella-sh/ebb/releases/tag/v0.2.4) tarball. Both published checksum files verified. The installed MCP self-test reports `dataVersion` **0.2.4**; the release-time CI size report records a packed registry rule count of **2,944**.
- npm exposes SLSA provenance metadata and release CI reports successful attestation. Independent verification is inconclusive: `npm audit signatures` failed to download verification material, and local `gh attestation verify` could not initialize the public Sigstore verifier for either bundle. GitHub reports the annotated tag as unsigned. The software release has no signed lifecycle data bundle attached; verification of separate public data assets remains open.
- A clean Deno consumer imported the exact [JSR release](https://jsr.io/@velella/ebb@0.2.4) and ran `check()`. The public JSR export map has no separate CLI, MCP, SBOM, CLE, OpenEoX, or `vers/pep440` entry points. API freeze coverage for every new export, the released Go/Python readers, and full public site/API replay remain unverified.

## Roadmap acceptance against the published version

| Case | Public result |
| --- | --- |
| [#2072](https://github.com/velella-sh/ebb/issues/2072) | Partial: npm `lookupProduct("node", "24.0.0")` returned one finding. `ebb pick-version` reports an unknown command; the CLI advertises `ebb versions`. The full recommendation case remains open. |
| [#2076](https://github.com/velella-sh/ebb/issues/2076) | Partial: npm `readSbom()` and `checkSbom()` read a CycloneDX component at `/components/0` and returned `deprecated` for `request@2.88.2`; `enrichSbom(..., { predictions: true })` ran. Prediction round-trip and SPDX cases were not replayed on the public artifact. |
| [#2079](https://github.com/velella-sh/ebb/issues/2079) | npm `pep440Matches` accepted `1.4.7` under `~=1.4` and rejected `2.0`. JSR has no `./vers/pep440` export. |
| [#2082](https://github.com/velella-sh/ebb/issues/2082) | The release run includes packed lifecycle reader tests. Public npm matching was not replayed; JSR does not expose these readers as subpaths. |
| [#2085](https://github.com/velella-sh/ebb/issues/2085) | npm includes `registry/github-actions-shas.json`. Signed history loading, as-of lookup, and SHA resolution were not replayed against the public package. |
| [#2088](https://github.com/velella-sh/ebb/issues/2088) | npm and JSR `check()` returned `deprecated` for `pkg:npm/request@2.88.2`. Full public API contract replay remains open. |
| [#2091](https://github.com/velella-sh/ebb/issues/2091) | npm `nextCodename("debian", "bookworm")` returned `trixie` (13) with a Debian source. JSR exposes the subpath; its result was not replayed. |
| [#2095](https://github.com/velella-sh/ebb/issues/2095) | Public npm/PyPI version metadata and static API comparison were not replayed. |
| [#2098](https://github.com/velella-sh/ebb/issues/2098) | **Fails:** the published npm package returned `ok` on 2026-12-14 for `pkg:deb/debian/tar` `1.34+dfsg-1.2+deb12u1`, `pkg:deb/ubuntu/tar` `1.35+dfsg-3ubuntu0.5`, `pkg:apk/alpine/coreutils` `9.7-r1`, and `pkg:rpm/redhat/tar` `1.34-6.el9_1`; the expected verdict was `scheduled`. Candidate passes recorded in #2105 came from later commits. |
| [#2101](https://github.com/velella-sh/ebb/issues/2101) | Partial: npm `check()` returned `end-of-life` for `pkg:generic/helm-repository/stable` at `1.0.0`. Chart PURL coverage remains to be replayed. |
| [#2104](https://github.com/velella-sh/ebb/issues/2104) | [Action CI](https://github.com/velella-sh/ebb/actions/runs/49164512951) and [hook CI](https://github.com/velella-sh/ebb/actions/runs/49164512809) passed on the release commit. The released refs and xeol-compatible output were not independently replayed. |

## Release asset hashes

| Asset | SHA-256 |
| --- | --- |
| `ebb-conformance-0.2.4.tar.gz` | `176fa119fb3cf72ff32d26a2341785224ec8a7f8fd86f82788cf96ee64738492` |
| `ebb-conformance-0.2.4.tar.gz.sha256` | `0abe6b0add189f227628a0e8d7dac31b22b3f9d14da4a76114142cb529527252` |
| `ebb-conformance-0.2.4.tar.gz.sigstore.json` | `d09f2607cb2dab7480f6417334ad9e163ab9ba7dc4dc9d1950e8fa17af79a11a` |
| `size-and-scale-0.2.4.json` | `9a13291a8d66cbc1523d77a828cdadbc49db07f52f8ac254461d2abb1f8d0745` |
| `velella-ebb-0.2.4.tgz` | `af80b276bcae55aa2677de53b424e5f1cf7bec19a9975acb1f6fd8dd3e8de404` |
| `velella-ebb-0.2.4.tgz.sha256` | `ca44002cecac39920fb62082a54ba9ecc5ad4b5c73d33309bed291e9fd1d0fa9` |
| `velella-ebb-0.2.4.tgz.sigstore.json` | `659eab7dfe449bb5892fd34955a7b357e5f31a2e888681b3b1f2db182b8c3c0f` |
