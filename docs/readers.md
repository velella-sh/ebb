---
title: Ebb readers
description: Install an Ebb reader and check lifecycle data in your application.
layout: doc
permalink: /readers/
---

## JavaScript and TypeScript

Use Node.js 22 or later. Install `@velella/ebb` and use the library or CLI to check components. [JavaScript quickstart](https://velella.sh/ebb/quickstart/)

The v0.2.7 candidate keeps the published minimums for all three readers. We announce increases at least one release in advance. TypeScript 5.9 is the compiler used to build Ebb. JavaScript consumers do not need to install it.

## Go

Add the `github.com/velella-sh/ebb-go` module to your Go 1.26 or later module.

```sh
go get github.com/velella-sh/ebb-go@v0.1.1
```

The earlier path `github.com/velella-sh/ebb/readers/go` is deprecated. Import `github.com/velella-sh/ebb-go` as `ebb`. Read a local registry with `ebb.LoadRegistry` and pass it to `ebb.NewChecker` using `ebb.WithRegistry`. Reuse the checker across components with `checker.Check(purl, version)`. The module passes 23 shared matching, event, prediction and alias vectors and skips the Maven version vector. [Ebb for Go](https://velella.sh/ebb/go/) covers installation, an example and conformance.

## Python

Install `velella-ebb` from PyPI into a virtual environment. It needs Python 3.11 or later.

```sh
python -m pip install velella-ebb==0.1.1
```

```python
from velella_ebb import load

reader = load("npm.json")
result = reader.check("pkg:npm/next", "12.3.4")
print(result.status, result.event, result.deadline)
```

The package passes 23 shared matching, event, prediction and alias vectors and 17 maintainer-declaration vectors. It skips the Maven version vector. [Ebb for Python](https://velella.sh/ebb/python/) covers installation, conformance and attestation checks.

## Input limits

The **0.1.1 releases** installed above have a fixed 16 MiB limit per document. Both loaded a 16,775,783-byte registry and rejected one of 16,778,424 bytes. See the [baseline measurements](https://github.com/velella-sh/ebb/blob/main/metrics/size/readers.json).

The **source builds** below default to 512 MiB (536,870,912 bytes) per registry or bundle. Pass a positive byte count to change the limit. Reuse the checker or reader across queries so that it indexes the package URLs once.

| Reader | Set the input limit |
| --- | --- |
| [Go](https://github.com/velella-sh/ebb-go/pull/4) | `ebb.LoadRegistryWithLimit(r, maxBytes)` or `ebb.LoadBundleWithLimit(r, digest, maxBytes)` |
| [Python](https://github.com/velella-sh/ebb-python/pull/7) | `load(path, max_bytes=limit)` for a path or URL |

Both source builds loaded the same 100,000 synthetic rules and passed all 1,000 queries in a local development run. The generated registry files in that run totalled 305,915,381 bytes. The largest single document tested was the 122,787,158-byte npm registry. [Published profile verification](https://github.com/velella-sh/ebb/issues/2239) is a separate release check.

## Verify signed data

Download the full Ebb data bundle and its detached Sigstore signature. Verify the signer and bundle integrity before replacing a cache. The verified-reader contract covers release discovery, preserving the last verified copy offline, and rollback handling. [Verification commands](verify.md#verify-the-published-snapshot-and-release-log) · [Reader contract](spec/distribution.md#elf-dist-04)

The optional [incremental data updates](spec/incremental-data-updates.md) contract adds a frozen, language-neutral delta manifest and vectors in `conformance/vectors/incremental-data-updates.json`. Readers may keep downloading and verifying the full bundle; a delta is only a bounded copy/insert recipe whose reconstructed bytes must pass the same full verification. The standalone Python validator and the TypeScript reader check the same positive, negative and uncertain vectors, so Go, Python and JavaScript readers share the frozen field semantics without changing the existing full-bundle contract.
