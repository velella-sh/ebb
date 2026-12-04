---
title: Verify an Ebb release
description: Verify the provenance and exact bytes of an Ebb package, data bundle and release log.
layout: doc
permalink: /verify/
---

Ebb publishes and signs lifecycle data separately from the npm package. The data release workflow verifies each bundle and the accompanying release log with Sigstore Cosign before publication. The same checks can be run on the downloaded files.

## Verify the published snapshot and release log

This example uses [data-v2026.11.11](https://github.com/velella-sh/ebb/releases/tag/data-v2026.11.11). Run it in an empty directory with the [GitHub CLI](https://cli.github.com/) and [Cosign](https://docs.sigstore.dev/cosign/system_config/installation/) installed.

```bash
version=2026.11.11
gh release download "data-v$version" --repo velella-sh/ebb \
  --pattern "ebb-data-$version*.json" \
  --pattern 'release-log.jsonl*' --pattern SHA256SUMS
sha256sum --check SHA256SUMS

issuer=https://token.actions.githubusercontent.com
identity='^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$'
for artifact in "ebb-data-$version.json" release-log.jsonl; do
  cosign verify-blob --bundle "${artifact}.sigstore.json" \
    --certificate-oidc-issuer "$issuer" \
    --certificate-identity-regexp "$identity" "$artifact" || exit 1
done
```

Success requires `Verified OK` for both files. Replace the version when checking a newer data release. The identity and issuer limits come from the [data-release workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/data-release.yml). The checksum checks transfer integrity. Cosign binds the bytes to Ebb's release workflow.

After verifying both signatures, compare the bundle's SHA-256 to the signed log's `bundleSha256` for that version. Consumers can use Ebb's [offline verification and chained release log](https://velella.sh/ebb/data/) with a package version that supports the bundle's format.

## Verify an npm and GitHub package release

Use the version from a [GitHub release](https://github.com/velella-sh/ebb/releases) that includes the npm tarball, its checksum and its `sigstore.json` attestation. In an empty directory containing no other packages, replace `PACKAGE_VERSION` with that release's version.

```bash
version=PACKAGE_VERSION
tag="v$version"
tarball="velella-ebb-$version.tgz"
repo=velella-sh/ebb

gh release download "$tag" --repo "$repo" --pattern "$tarball*"
sha256sum --check "$tarball.sha256"
gh attestation verify "$tarball" --bundle "$tarball.sigstore.json" \
  --repo "$repo" --signer-workflow "$repo/.github/workflows/release.yml" \
  --source-ref "refs/tags/$tag"

mkdir npm-registry
cd npm-registry
npm pack "@velella/ebb@$version"
cmp "../$tarball" "$tarball"
npm init -y >/dev/null
npm install "@velella/ebb@$version" --save-exact --ignore-scripts --no-audit --no-fund
npm audit signatures
test "$(npm view "@velella/ebb@$version" dist.attestations.provenance.predicateType)" = https://slsa.dev/provenance/v1
```

The [package release workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/release.yml) checks the source commit as well as the workflow and release tag. It compares the bytes obtained from npm with the tarball it built. It also checks the latest signed data release with the Cosign commands above.

## Check a release candidate

A pull request that changes the release workflow builds and measures a candidate tarball. Clean consumer tests install that exact tarball and exercise the public exports, CLI, MCP server and scanner bridge. The job summary records the source commit, tarball checksum and test counts. The workflow uploads the tarball and its checksum as the `npm-release` artifact after the tests pass without skips.

A maintainer can run the Release workflow on `main` to repeat those checks. To also record candidate build provenance in GitHub's attestation store, explicitly set the `attest` input to true. That run verifies the candidate's workflow, branch and commit and supplies the signed bundle as the separate `npm-provenance` workflow artifact. A manual run builds artifacts without publishing a package or GitHub release.
