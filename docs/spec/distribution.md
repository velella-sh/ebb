---
title: Distribution and signatures
description: Registry and bundle formats, content hashes, and Sigstore verification.
layout: doc
permalink: /spec/distribution/
---

### ELF-DIST-01

A registry MUST declare `schemaVersion: "ebb.registry.v2"`, its `ecosystem`, and a `rules` array. The optional `freshness.maxReviewAgeDays` is a review threshold. Registry rules MUST satisfy the [rule and evidence requirements](https://velella.sh/ebb/spec/rule/). [Registry v2 schema](https://github.com/velella-sh/ebb/blob/main/schemas/registry.v2.schema.json)

### ELF-DIST-02

A consumer claiming the bundle profile MUST read and validate the declared bundle format. A bundle carries a `manifest` and `files` keyed by path. The manifest records the bundle format, release version, minimum Ebb implementation version, UTC creation time, content digest and per-file entries. Bundle v2 adds a sequence number. It may also carry an ecosystem scope and digest indexes. Each published release uses the tag `data-vYYYY.MM.DD`, with `.N` for a same-day revision. [Bundle v1 schema](https://github.com/velella-sh/ebb/blob/main/schemas/data-bundle.v1.schema.json) · [Bundle v2 schema](https://github.com/velella-sh/ebb/blob/main/schemas/bundle.v2.schema.json) · [Decision 0006](https://velella.sh/ebb/decisions/0006-data-bundle/)

**Compatibility notice.** Ebb 0.2.6 deprecates `ebb.data-bundle.v1` in favor of `ebb.data-bundle.v2` and `ebb.rule.v1` in favor of v2 rules inside `ebb.registry.v2`. Both v1 formats are scheduled for removal in Ebb 0.2.7. During 0.2.6, readers continue to support both bundle versions. The primary signed asset and release log use v2. The additional `ebb-data-<version>-v1.json` has its own detached `.sigstore.json` signature. [Migration notice](https://velella.sh/ebb/api-stability/#v1-retirement)

A verified reader discovering a stable Ebb release MUST choose the highest numeric published `data-vYYYY.MM.DD[.N]` tag with both `ebb-data-<version>.json` and its detached `.sigstore.json` asset. Ignore drafts, prereleases in the stable channel, software releases, and candidates missing either asset. The reader MUST confirm that the verified manifest version matches the chosen tag. It may also fetch `release-log.jsonl` with its corresponding detached signature.

### ELF-DIST-03

A consumer MUST check the bundle's declared file set, sizes, SHA-256 digests and registry validity. The per-file digest is calculated over canonical UTF-8 JSON. Sort object keys by UTF-16 code units at each level, retain array order, encode strings with JSON string escaping, write safe integers in decimal, and omit insignificant whitespace. Compute the manifest's `contentDigest` over the UTF-8 concatenation of `<path> <sha256>\n` lines sorted by path, and prepend `sha256:` to the hex result. The transport SHA-256 of the downloaded file covers its exact bytes instead.

Before installation, a verified reader MUST check the supported format and minimum implementation version. Unsigned per-ecosystem files and `SHA256SUMS` cannot serve as authenticated inputs in verified mode. The full bundle remains independently usable when release-log verification is omitted.

### ELF-DIST-04

A consumer accepting a signed bundle MUST verify the detached Sigstore bundle against the downloaded bytes, a trusted issuer, and the expected publisher identity. Ebb data releases use the issuer `https://token.actions.githubusercontent.com` and the `velella-sh/ebb` data-release workflow on `main` or a data release tag. A failed identity or signature check MUST prevent acceptance. A consumer installing an update MUST enforce its supported format and rollback rules. [Data bundle verification](https://velella.sh/ebb/data/#trust-model-and-verification)

Ebb's expected identity is `velella-sh/ebb/.github/workflows/data-release.yml` at `refs/heads/main` or a `refs/tags/data-vYYYY.MM.DD[.N]` ref. A verified reader MUST use a trusted Sigstore root. A reader consuming the optional release log in verified mode MUST authenticate the log's bytes under the same signer policy and check that it extends any previously verified copy.

A verified reader MUST stage verified bytes and atomically replace the active cache only after the checks pass. The reader MUST preserve the active bundle on failure, including when a download is partial. An offline reader MUST use the last verified bundle and report its age from `createdAt`. An empty verified cache in offline mode is an error.

When both manifests contain a sequence, an incoming lower sequence is a rollback. An older `createdAt` or lower release version is also a rollback. Creation time and version still apply to supported bundles without a sequence. A verified reader MUST refuse a rollback and keep the existing cache for the same verified release version and content digest. An explicitly requested older release may be verified and stored separately while the active verified cache stays in use.

| Failure | Result category |
| --- | --- |
| Release unavailable, download interrupted, or network error | Download failed, preserving any active verified bundle |
| Detached signature missing, invalid, or does not bind the bytes | Signature verification failed |
| Issuer or workflow identity does not match the policy | Signer policy failed |
| Bundle format or minimum implementation version unsupported | Incompatible bundle |
| File set, sizes, digests, or registry content invalid | Bundle integrity failed |
| Incoming release or authenticated history rolls back cached data | Rollback refused |
| No verified bundle is available offline | Verified cache unavailable |

## Verify a published Ebb bundle

Run these commands in an empty directory with GitHub CLI, Cosign and `shasum` installed. The example uses the public release verified on 2026-11-28. For a later release, use its exact tag and matching artifact names.

```bash
tag=data-v2026.11.11
bundle=ebb-data-2026.11.11.json
gh release download "$tag" --repo velella-sh/ebb \
  --pattern "$bundle" --pattern "$bundle.sigstore.json" --pattern SHA256SUMS
awk -v file="$bundle" '$2 == file { print }' SHA256SUMS | shasum -a 256 -c -
cosign verify-blob \
  --bundle "$bundle.sigstore.json" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$' \
  "$bundle"
```

The checksum and Cosign v3.1.6 returned these lines.

```text
ebb-data-2026.11.11.json: OK
Verified OK
```

The [static JSON API](https://velella.sh/ebb/static-api/) is an optional way to distribute views of the rules. A format consumer can read the same rule shape from another distribution without implementing the Ebb endpoints.
