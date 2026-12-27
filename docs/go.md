---
title: Ebb for Go
description: Add the ebb-go module and check lifecycle data from Go.
layout: doc
permalink: /go/
---

The `github.com/velella-sh/ebb-go` module reads Ebb lifecycle registries and signed data bundles in Go. Its package name is `ebb`. It needs Go 1.26 or later, and its only dependency is the upstream Package URL parser `packageurl-go`. The source is in [velella-sh/ebb-go](https://github.com/velella-sh/ebb-go).

## Install

Add a pinned version to a module. This starts a new one in an empty directory, with Go 1.26 or later.

```sh
go mod init quickstart
go get github.com/velella-sh/ebb-go@v0.4.0
```

The earlier path `github.com/velella-sh/ebb/readers/go` is deprecated. Replace its imports with `github.com/velella-sh/ebb-go`.

## Check a component

Download the newest signed data from its fixed address and verify it in an empty directory. This needs curl and [Cosign](https://docs.sigstore.dev/cosign/system_config/installation/).

```sh
base=https://github.com/velella-sh/ebb/releases/download/data-latest
for file in ebb-data-latest.json ebb-data-latest.json.sigstore.json ebb-data-latest.json.sha256; do
  curl -fsSLO "$base/$file"
done
sha256sum --check ebb-data-latest.json.sha256
cosign verify-blob --bundle ebb-data-latest.json.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$' \
  ebb-data-latest.json
```

Save this as `main.go`.

```go
package main

import (
	"fmt"
	"log"
	"os"
	"strings"

	ebb "github.com/velella-sh/ebb-go"
)

func main() {
	sum, err := os.ReadFile("ebb-data-latest.json.sha256")
	if err != nil {
		log.Fatal(err)
	}
	f, err := os.Open("ebb-data-latest.json")
	if err != nil {
		log.Fatal(err)
	}
	defer f.Close()
	bundle, err := ebb.LoadBundle(f, strings.Fields(string(sum))[0])
	if err != nil {
		log.Fatal(err)
	}
	checker, err := ebb.NewChecker(ebb.WithBundle(bundle))
	if err != nil {
		log.Fatal(err)
	}
	result, err := checker.Check("pkg:npm/next", "12.3.4")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(result.Verdict, result.Event)
	for _, rule := range result.Matches {
		fmt.Println(rule.ID, rule.Deadline, rule.Sources[0].URL)
	}
}
```

Run it.

```sh
go mod tidy
go run .
```

It prints the same answer as `ebb check`.

```text
unsupported end-of-support
npm.package.next.12.support-end 2023-10-26 https://nextjs.org/support-policy
```

`result.Verdict` is the status word that the Ebb TypeScript package and the other readers use: `deprecated`, `unsupported`, `end-of-life`, `removed` or `scheduled` when a rule matches, `ok` for a known component outside every range, and `no-data` when Ebb has no rules for the component or the version is older than every finished release line. `no-data` is not evidence of support. Read the error before using the result: `ErrUnsupportedScheme` means the module cannot make the comparison.

Create one checker and reuse it across components. The [CycloneDX example](https://github.com/velella-sh/ebb-go/tree/main/examples/sbom) reads an SBOM and reports affected components with their events and evidence.

Optional predictions go in `ebb.WithPredictions` and appear in the result's separate `Predictions` field. The [README](https://github.com/velella-sh/ebb-go#readme) covers the full API.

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
