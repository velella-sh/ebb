---
title: Ebb readers
description: Install an Ebb reader and check lifecycle data in your application.
layout: doc
permalink: /readers/
---

## JavaScript and TypeScript

Install `@velella/ebb` and use the library or CLI to check components. [JavaScript quickstart](https://velella.sh/ebb/quickstart/)

## Go

The Go module uses Go 1.26 or later. Once the Go module tag is available, install the pinned version in your application's module.

```sh
go get github.com/velella-sh/ebb/readers/go@v0.1.0
```

Import `github.com/velella-sh/ebb/readers/go` as `ebb`. Read a local registry with `ebb.LoadRegistry` and pass it to `ebb.NewChecker` using `ebb.WithRegistry`. Reuse the checker across components with `checker.Check(purl, version)`. The checker also accepts verified bundles and supports the SemVer, npm, Go and PEP 440 VERS schemes. [Go module documentation](https://github.com/velella-sh/ebb/tree/main/readers/go)

The CycloneDX example reads an SBOM and reports affected components with their lifecycle events and evidence. [SBOM scanner example](https://github.com/velella-sh/ebb/tree/main/readers/go/examples/sbom)
