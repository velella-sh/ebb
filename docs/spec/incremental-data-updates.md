---
title: Incremental data updates
description: Offline reconstruction of a signed lifecycle data bundle from a bounded delta manifest.
layout: doc
permalink: /spec/incremental-data-updates/
---

This chapter adds an optional reconstruction recipe to the [signed distribution profile](https://velella.sh/ebb/spec/distribution/). A delta never replaces the full bundle: releases still publish the signed bundle, and a reader can always download it unchanged.

## Delta manifest

The wire schema is [`schemas/data-delta.v1.schema.json`](https://github.com/velella-sh/ebb/blob/main/schemas/data-delta.v1.schema.json). Units are bytes for all sizes and offsets, counts for sequences and operation counts, and lowercase hexadecimal for SHA-256 values. Timestamps are UTC as in data bundles. Unknown schema versions, unknown fields, non-canonical base64, and out-of-range values are invalid.

A delta has a canonical JSON `manifest` and ordered `operations`. `manifest.base` identifies the exact previous bundle bytes: version, sequence, createdAt, contentDigest, byte length and SHA-256. `manifest.target` identifies the reconstructed `ebb.data-bundle.v2` bytes with the same identity fields, its `minimumEbbVersion`, and a reference to the target signature asset by file name and SHA-256. `copyBytes` and `insertBytes` sum to `target.bytes`.

### ELF-INCR-01

A delta manifest MUST declare `schemaVersion` `ebb.data-delta.v1`, the complete base and target identities, target signature asset reference, operation count, and byte counters. A producer MUST publish the delta beside the full signed target bundle; unknown schema versions MUST NOT be interpreted as another version.

### ELF-INCR-02

A producer MUST emit only bounded `copy` and `insert` operations, with copy ranges inside the base bundle and contiguous output offsets starting at zero. A producer SHOULD omit a delta when its compressed transfer size, including the manifest, is not smaller than the compressed full target bundle. A reader MUST accept the full bundle when no delta exists.

## Reconstruction and matching

An offline update accepts all files explicitly: the delta manifest, a base bundle, and the target signature. A base bundle matches only when its exact bytes, byte length, parsed bundle version, sequence, createdAt and contentDigest equal `manifest.base`. A base change is a refusal, not a merge. Matching a delta never relaxes rollback protection, cache locking, release history or signer policy.

### ELF-INCR-03

A consumer MUST validate schema version, base identity, operation count, copy ranges, output size, byte counters and memory budget before allocating or staging target bytes. A consumer MUST reject an invalid delta and MUST leave the active cache unchanged on any failure, including corruption, interruption or a bad target signature.

### ELF-INCR-04

A consumer MUST reconstruct the target byte for byte and MUST verify the reconstructed bytes with full signed bundle verification, including its target signature reference, content digest and minimum Ebb version. A conforming reader MUST continue to read existing full bundles unchanged, and online updates MUST fall back to the full verified bundle when the delta is absent or the active base is incompatible.

## Examples

The standalone vectors in [`conformance/vectors/incremental-data-updates.json`](https://github.com/velella-sh/ebb/blob/main/conformance/vectors/incremental-data-updates.json) cover valid reconstruction, stale-base rejection, bounded-range and memory-budget failures, corrupt base64, target digest mismatch and unknown schema versions. The reference CLI exposes `ebb update --offline --delta <delta.json> --base <base.json> --signature <signature.json>` and `ebb verify <delta.json> --base <base.json>`.
