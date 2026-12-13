---
title: Ebb readers
description: Install an Ebb reader and check lifecycle data in your application.
layout: doc
permalink: /readers/
---

## JavaScript and TypeScript

Install `@velella/ebb` and use the library or CLI to check components. [JavaScript quickstart](https://velella.sh/ebb/quickstart/)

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

Both the Go and the Python reader refuse a document larger than 16 MiB (16,777,216 bytes), and neither lets you change that cap yet. Measured with the seeded generator, each reader loads a synthetic registry document of 16,775,783 bytes and rejects one of 16,778,424 bytes, one more generated entry. The latest data release bundle is 2,191,156 bytes, about 13% of the cap. Even the first projection step, 10,000 generated entries, is 26.7 MB compact and 36.3 MB in full, so projected data will not load until the cap is raised. The figures and method are in [`metrics/size/readers.json`](https://github.com/velella-sh/ebb/blob/main/metrics/size/readers.json).

## Verify signed data

Download the full Ebb data bundle and its detached Sigstore signature. Verify the signer and bundle integrity before replacing a cache. The verified-reader contract covers release discovery, preserving the last verified copy offline, and rollback handling. [Verification commands](verify.md#verify-the-published-snapshot-and-release-log) · [Reader contract](spec/distribution.md#elf-dist-04)
