---
title: Lifecycle Format conformance claims
description: How to state the scope and evidence of an Ebb Lifecycle Format conformance claim.
layout: doc
permalink: /spec/conformance-claims/
---

This policy follows the [Ebb Lifecycle Format governance](../../GOVERNANCE.md). The reader results below apply to `1.0.0-rc.2`.

An implementation may claim “conforms to Ebb Lifecycle Format 1.0” as a consumer or producer once it passes the applicable [conformance suite](https://velella.sh/ebb/conformance/) for every scheme and profile the claim declares. A producer checks the documents it emits against the schema and the specification's semantic requirements. A consumer runs the vectors for its declared schemes and profiles. An applicable skipped vector does not count as a pass.

Include the implementation version, role, suite version, schemes, profiles, and UTC test date. When running against a release candidate or a source checkout, identify the candidate and the exact checkout tested. Link the report or commands so readers can repeat the test.

## README example

> Acme Reader 2.3.0 conforms to Ebb Lifecycle Format 1.0 (consumer). Suite 1.0.0, schemes `semver` and `npm`, core profile, tested YYYY-MM-DD UTC.

Replace the example scope and date with the recorded result. Use the release-candidate version in a claim about a candidate.

## Reference reader results for 1.0.0-rc.2

The suite version was `1.0.0-rc.2`, tested on 2026-12-02 UTC from [checkout c5c20ba](https://github.com/velella-sh/ebb/tree/c5c20bafb4b07ab86e749b3222e126ba334f63b8). Both are consumers. Both skipped the `maven-case-sensitive` vector because Maven is outside their declared schemes.

| Reader | Tested schemes | Tested profiles | Results |
| --- | --- | --- | --- |
| [Go v0.1.0](https://pkg.go.dev/github.com/velella-sh/ebb/readers/go@v0.1.0), now [ebb-go](https://github.com/velella-sh/ebb-go) | `semver`, `npm`, `golang`, `pep440`, `pypi` | Core, `ebb.prediction.v1`, `historical-projection`, `purl-aliases` | 23 passed, 0 failed, 1 outside scope |
| [Python 0.1.0 wheel built from source](https://github.com/velella-sh/ebb/tree/c5c20bafb4b07ab86e749b3222e126ba334f63b8/readers/python#readme) | `semver`, `npm`, `pep440`, `pypi` | Core, `ebb.prediction.v1`, `historical-projection`, `purl-aliases`, `maintainer-declaration` | 23 passed, 0 failed, 1 outside scope in the default suite. All 17 declaration vectors passed. |

The Go module moved to [velella-sh/ebb-go](https://github.com/velella-sh/ebb-go). Its v0.1.1 release was rerun on 2026-12-04 UTC against the suite built from [commit 96ee2af](https://github.com/velella-sh/ebb/tree/96ee2af85063b430471775f819eba48d2bb99a48) with the same result: 23 passed, 0 failed, 1 outside scope. To replay it, install the adapter with `go install github.com/velella-sh/ebb-go/cmd/ebb-conformance@v0.1.1` and use that binary. The [instructions](https://github.com/velella-sh/ebb-go#develop) describe running the shared suite.

## Report an incorrect claim

Report an incorrect claim to the implementation's issue tracker with the claim URL, implementation and suite versions, relevant vector IDs, and reproduction steps. If the problem is in the Ebb specification or suite, [file an Ebb issue](https://github.com/velella-sh/ebb/issues/new/choose) and link the affected requirement and vector. Claims are statements by the implementation's maintainers, supported by their test results.
