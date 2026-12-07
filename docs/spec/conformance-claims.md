---
title: Lifecycle Format conformance claims
description: How to state the scope and evidence of an Ebb Lifecycle Format conformance claim.
layout: doc
permalink: /spec/conformance-claims/
---

This policy follows the [Ebb Lifecycle Format governance](../../GOVERNANCE.md). The reader results below record the suite they were tested against.

An implementation may claim “conforms to the Ebb Lifecycle Format” as a consumer or producer once it passes the applicable [conformance suite](https://velella.sh/ebb/conformance/) for every scheme and profile the claim declares. A producer checks the documents it emits against the schema and the specification's semantic requirements. A consumer runs the vectors for its declared schemes and profiles. An applicable skipped vector does not count as a pass.

Include the implementation version, role, suite source, schemes, profiles, and UTC test date. Identify the suite by the Ebb release that published it or by the exact Ebb commit it was built from. Link the report or commands so readers can repeat the test.

## README example

> Acme Reader 2.3.0 conforms to the Ebb Lifecycle Format (consumer). Suite from Ebb 0.2.1, schemes `semver` and `npm`, core profile, tested YYYY-MM-DD UTC.

Replace the example scope and date with the recorded result.

## Reference reader results

The suite was tested on 2026-12-02 UTC from [checkout c5c20ba](https://github.com/velella-sh/ebb/tree/c5c20bafb4b07ab86e749b3222e126ba334f63b8). Both are consumers. Both skipped the `maven-case-sensitive` vector because Maven is outside their declared schemes.

| Reader | Tested schemes | Tested profiles | Results |
| --- | --- | --- | --- |
| [Go v0.1.0](https://pkg.go.dev/github.com/velella-sh/ebb/readers/go@v0.1.0), now [ebb-go](https://github.com/velella-sh/ebb-go) | `semver`, `npm`, `golang`, `pep440`, `pypi` | Core, `ebb.prediction.v1`, `historical-projection`, `purl-aliases` | 23 passed, 0 failed, 1 outside scope |
| [Python 0.1.0 wheel built from source](https://github.com/velella-sh/ebb/tree/c5c20bafb4b07ab86e749b3222e126ba334f63b8/readers/python#readme) | `semver`, `npm`, `pep440`, `pypi` | Core, `ebb.prediction.v1`, `historical-projection`, `purl-aliases`, `maintainer-declaration` | 23 passed, 0 failed, 1 outside scope in the default suite. All 17 declaration vectors passed. |

The Go module moved to [velella-sh/ebb-go](https://github.com/velella-sh/ebb-go). Its v0.1.1 release was rerun on 2026-12-04 UTC against the suite built from [commit 96ee2af](https://github.com/velella-sh/ebb/tree/96ee2af85063b430471775f819eba48d2bb99a48) with the same result: 23 passed, 0 failed, 1 outside scope. To replay it, install the adapter with `go install github.com/velella-sh/ebb-go/cmd/ebb-conformance@v0.1.1` and use that binary. The [instructions](https://github.com/velella-sh/ebb-go#develop) describe running the shared suite.

## 0.2.2 candidate reader results

On 2026-12-05 UTC, the official reader jobs ran the 78 consumer vectors from [Ebb commit `4b206e9`](https://github.com/velella-sh/ebb/tree/4b206e9ea13b8259016e42aaffafd8ac701e04bd). Both jobs recorded the same conformance tree `e38832c3a1d2e0a8c161a686e5d63d6e75dffeb2` and packed asset SHA-256 `70fc1e26df66f411e89c85b59b24346d292150b6d2980da7e23b030a2d0f58d9`.

| Reader | Tested schemes | Tested profiles | Results |
| --- | --- | --- | --- |
| Go [CI at `0285bec`](https://github.com/velella-sh/ebb-go/actions/runs/47485883759) | `semver`, `npm`, `golang`, `pep440`, `pypi` | Core, `ebb.prediction.v1`, `historical-projection`, `purl-aliases` | 66 passed, 3 failed, 9 outside scope |
| Python [CI at `552a527`](https://github.com/velella-sh/ebb-python/actions/runs/47485888307) | `semver`, `npm`, `pep440`, `pypi` | Core, `ebb.prediction.v1`, `historical-projection`, `purl-aliases` | 63 passed, 4 failed, 11 outside scope |

Both adapters exit without responding to the impossible calendar day, UTC timestamp and timestamp with an offset. Python also returns the stored alias rule in `alias-prefers-direct-rule`, where the canonical PURL has its own matching rule. Both runs skip Maven and the optional `replacements` profile. The Python run also skips Go.

## 0.2.2 published-suite reader results

On 2026-12-07 UTC, the reader CI jobs verified and ran the signed [0.2.2 release archive](https://github.com/velella-sh/ebb/releases/tag/v0.2.2) with SHA-256 `ccc878fb5d570014c25e439a1522c91257c4b65dd383a2e7ae6d46adb1962da0`. These results identify the reader commits tested in CI.

| Reader | Environment | Consumer suite | Replacements profile |
| --- | --- | --- | --- |
| [Go CI at `5b06438`](https://github.com/velella-sh/ebb-go/actions/runs/47809111811/attempts/2) | Go 1.26 and 1.27 | 74 passed, 0 failed, 4 skipped per version | 5 passed, 0 failed, 0 skipped |
| [Python CI at `d2d1f3b`](https://github.com/velella-sh/ebb-python/actions/runs/47809106480/attempts/2) | Installed wheels on Python 3.11–3.15 | 72 passed, 0 failed, 6 skipped per version | 5 passed, 0 failed, 0 skipped |

Both readers skipped four Maven vectors. Python also skipped two Go vectors. Python passed all 17 maintainer-declaration vectors on every tested version.

## Report an incorrect claim

Report an incorrect claim to the implementation's issue tracker with the claim URL, implementation and suite versions, relevant vector IDs, and reproduction steps. If the problem is in the Ebb specification or suite, [file an Ebb issue](https://github.com/velella-sh/ebb/issues/new/choose) and link the affected requirement and vector. Claims are statements by the implementation's maintainers, supported by their test results.
