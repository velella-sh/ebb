---
title: Ebb for Go
description: Add the ebb-go module and check lifecycle data from Go.
layout: doc
permalink: /go/
---

The `github.com/velella-sh/ebb-go` module reads Ebb lifecycle registries and signed data bundles in Go. Its package name is `ebb`. It needs Go 1.26 or later, and its only dependency is the upstream Package URL parser `packageurl-go`. The source is in [velella-sh/ebb-go](https://github.com/velella-sh/ebb-go).

## Install

Add a pinned version to your module.

```sh
go get github.com/velella-sh/ebb-go@v0.1.1
```

The earlier path `github.com/velella-sh/ebb/readers/go` is deprecated. Replace its imports with `github.com/velella-sh/ebb-go`.

## Check a component

The module evaluates data you supply. Download a registry file from the Ebb repository, for example the npm registry.

```sh
curl -sSfLO https://raw.githubusercontent.com/velella-sh/ebb/main/registry/npm.json
```

```go
package main

import (
	"fmt"
	"log"
	"os"

	ebb "github.com/velella-sh/ebb-go"
)

func main() {
	f, err := os.Open("npm.json")
	if err != nil {
		log.Fatal(err)
	}
	defer f.Close()
	registry, err := ebb.LoadRegistry(f)
	if err != nil {
		log.Fatal(err)
	}
	checker, err := ebb.NewChecker(ebb.WithRegistry(registry))
	if err != nil {
		log.Fatal(err)
	}
	result, err := checker.Check("pkg:npm/next", "12.3.4")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(result.Status, result.Event)
	for _, rule := range result.Matches {
		fmt.Println(rule.ID, rule.Deadline, rule.Sources[0].URL)
	}
}
```

This prints `affected end-of-support` and the rule `npm.package.next.12.support-end` with its deadline, `2023-10-26`, and its source. The status is `affected`, `not-affected` or `unknown`. Read the error before using the result: `ErrUnsupportedScheme` means the module cannot evaluate the component's version scheme. It supports SemVer, npm, Go and PEP 440 ranges.

Create one checker and reuse it across components. The [CycloneDX example](https://github.com/velella-sh/ebb-go/tree/main/examples/sbom) reads an SBOM and reports affected components with their events and evidence.

For signed data releases, verify the bundle with `cosign verify-blob` as described in [Verify a data release](https://velella.sh/ebb/verify/), then pass its `bundleSha256` to `ebb.LoadBundle`. `LoadBundle` checks the bundle's SHA-256, the digest and size of each file and the manifest's content address. Optional predictions go in `ebb.WithPredictions` and appear in the result's separate `Predictions` field. The [README](https://github.com/velella-sh/ebb-go#readme) covers the full API.

## Conformance

`ebb-go` v0.1.1 passes the shared [Lifecycle Format conformance](https://velella.sh/ebb/conformance/) suite.

| Vectors | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| Matching | 9 | 0 | 1 |
| Events | 8 | 0 | 0 |
| Predictions | 4 | 0 | 0 |
| Aliases | 2 | 0 | 0 |

The skipped vector needs Maven version ranges, which this module does not declare. The suite comes from Ebb commit `96ee2af`, pinned in the repository's `CONFORMANCE_SHA` and recorded in the [v0.1.1 release notes](https://github.com/velella-sh/ebb-go/releases/tag/v0.1.1). The release workflow runs it before publishing each tag.

## Verify the module

The Go command checks every downloaded module against the public checksum database, `sum.golang.org`, and records the hashes in `go.sum`. Confirm the module in your build has not changed since download.

```sh
go mod verify
```
