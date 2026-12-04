---
title: Ebb readers
description: Install an Ebb reader and check lifecycle data in your application.
layout: doc
permalink: /readers/
---

## JavaScript and TypeScript

Install `@velella/ebb` and use the library or CLI to check components. [JavaScript quickstart](https://velella.sh/ebb/quickstart/)

## Go

The Go module lives in [velella-sh/ebb-go](https://github.com/velella-sh/ebb-go) and uses Go 1.26 or later. Install the pinned version in your application's module.

```sh
go get github.com/velella-sh/ebb-go@v0.1.1
```

The earlier path `github.com/velella-sh/ebb/readers/go` is deprecated. Import `github.com/velella-sh/ebb-go` as `ebb`. Read a local registry with `ebb.LoadRegistry` and pass it to `ebb.NewChecker` using `ebb.WithRegistry`. Reuse the checker across components with `checker.Check(purl, version)`. The checker also accepts verified bundles and supports the SemVer, npm, Go and PEP 440 VERS schemes. [Go module documentation](https://github.com/velella-sh/ebb-go#readme)

The CycloneDX example reads an SBOM and reports affected components with their lifecycle events and evidence. [SBOM scanner example](https://github.com/velella-sh/ebb-go/tree/main/examples/sbom)

## Python

Install `velella-ebb` from PyPI into a virtual environment. It needs Python 3.11 or later.

```sh
python -m pip install velella-ebb==0.1.0
```

```python
from velella_ebb import load

reader = load("npm.json")
result = reader.check("pkg:npm/next", "12.3.4")
print(result.status, result.event, result.deadline)
```

The package passes 23 shared matching, event, prediction and alias vectors and 17 maintainer-declaration vectors. It skips the Maven version vector. [Ebb for Python](https://velella.sh/ebb/python/) covers installation, conformance and attestation checks.
