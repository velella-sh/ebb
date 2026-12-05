---
title: 0009 · Verify and cache signed data releases
description: Define release discovery, signature verification, cache replacement, and rollback for signed Ebb data.
layout: doc
permalink: /spec/proposals/0009-reader-verification/
---

## Summary

Clarify how verified readers discover, authenticate, and cache Ebb data under [ELF-DIST-02](https://velella.sh/ebb/spec/distribution/#elf-dist-02), [ELF-DIST-03](https://velella.sh/ebb/spec/distribution/#elf-dist-03), and [ELF-DIST-04](https://velella.sh/ebb/spec/distribution/#elf-dist-04). [Reader contract issue](https://github.com/velella-sh/ebb/issues/1481)

## Motivation

Readers need a common answer when a release is incomplete, a download fails, or a valid signature authenticates a release older than the cached copy. The format already has fields for these decisions.

## Specification text

### Before

The distribution chapter defines bundle formats, integrity checks, and signer identity. It leaves release discovery and cache decisions to implementations.

### After

Under **ELF-DIST-02**, find the latest stable data release by ordering the numeric components of published `data-vYYYY.MM.DD[.N]` tags. Ignore drafts, prereleases in the stable channel, software releases, and entries without both the full bundle `ebb-data-<version>.json` and its detached `.sigstore.json` asset. Check that the verified manifest version matches the chosen tag. A reader may additionally fetch `release-log.jsonl` with its corresponding detached signature.

Under **ELF-DIST-03**, validate the supported format, minimum implementation version, declared file set, file sizes, canonical SHA-256 digests, content digest, and registry validity before installing. Unsigned per-ecosystem files and `SHA256SUMS` cannot serve as authenticated inputs in verified mode. The full bundle remains independently usable when no release-log verification is requested.

Under **ELF-DIST-04**, authenticate the full bundle against its detached Sigstore bundle and a trusted Sigstore root. Require issuer `https://token.actions.githubusercontent.com` and the identity of `velella-sh/ebb/.github/workflows/data-release.yml` at `refs/heads/main` or a `refs/tags/data-vYYYY.MM.DD[.N]` ref. A reader that consumes the optional release log in verified mode authenticates its bytes using the same policy and checks that it extends any previously verified copy.

Stage the verified bytes and atomically replace the active cache only after all checks pass. Preserve the active bundle on any failure, including a partial download. While offline, use the last verified bundle and report its age from the manifest's `createdAt`. An empty verified cache in offline mode is an error.

When both manifests have a sequence, reject a lower incoming sequence. Reject an older `createdAt` or a lower release version, including for previously supported bundles without a sequence. Keep the existing cache for the same verified release version and content digest. An explicitly requested older release can be verified and stored separately without changing the active verified cache.

| Failure | Result category |
| --- | --- |
| Release unavailable, download interrupted, or network error | Download failed, preserving any active verified bundle |
| Detached signature missing, invalid, or does not bind the bytes | Signature verification failed |
| Issuer or workflow identity does not match the policy | Signer policy failed |
| Bundle format or minimum implementation version unsupported | Incompatible bundle |
| File set, sizes, digests, or registry content invalid | Bundle integrity failed |
| Incoming release or authenticated history rolls back cached data | Rollback refused |
| No verified bundle is available offline | Verified cache unavailable |

## Compatibility

Existing supported bundle formats and signer identities remain accepted. Older bundles without `sequence` continue to use their creation times and versions. This contract applies to verified update and optional verified history. It preserves local reads of already accepted bundle formats.

## Decision

The repository owner approved this proposal in the coordinating conversation on 2026-12-05 UTC. The [implementation pull request](https://github.com/velella-sh/ebb/pull/1635) records that decision for [#1481](https://github.com/velella-sh/ebb/issues/1481).
