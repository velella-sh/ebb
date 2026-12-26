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

## 0.2.7 candidate reader results

On 2026-12-19 UTC the three consumers below ran against the same [candidate source](https://github.com/velella-sh/ebb/tree/02540ab430d5f04e953282356a7c8d86f9d2fc97/conformance) and [coverage matrix](https://github.com/velella-sh/ebb/blob/02540ab430d5f04e953282356a7c8d86f9d2fc97/conformance/requirements.json). The local archive SHA-256 was `b421232b158b9f44fd46a31f4ac63ed9eae397d39ccaa8ad3f733e080ca0260c`. Its filename still uses the pre-bump package version 0.2.6. This is a candidate built from source, separate from the signed 0.2.6 release.

| Consumer | Passed | Failed | Outside selected schemes |
| --- | ---: | ---: | ---: |
| TypeScript at the candidate commit | 103 | 0 | 0 |
| [Go c7afbda](https://github.com/velella-sh/ebb-go/tree/c7afbda866145724622d934338386840f477c051) with [adapter patch](https://github.com/velella-sh/ebb/blob/main/docs/spec/reader-patches/go.patch) | 93 | 0 | 5 |
| [Python a33d177](https://github.com/velella-sh/ebb-python/tree/a33d177061e1c36da378b6c703c4f2ed296f26eb) with [adapter patch](https://github.com/velella-sh/ebb/blob/main/docs/spec/reader-patches/python.patch) | 91 | 0 | 7 |

All three readers also passed every query in the [synthetic scale profile](https://github.com/velella-sh/ebb/blob/02540ab430d5f04e953282356a7c8d86f9d2fc97/conformance/profiles/scale.json). The archive builder assembles sharded registries before sampling and checks the actual rule count against the profile.

### Gaps and decisions

| Requirement | Evidence and disposition |
| --- | --- |
| ELF-SCOPE-02, ELF-VERSION-01 | The [baseline](https://github.com/velella-sh/ebb/blob/faaf1434e4df97a013d481aa1f1ccb5ae6f40ae4/conformance/requirements.json) had only a publication check. The two address examples distinguish package versions from the canonical URL. |
| ELF-VERSION-02, ELF-VERSION-05 | Four schema pairs cover narrowing, expansion, annotations and an overlapping union. Unknown changes still require semantic review. |
| ELF-VERSION-03 | Three examples distinguish prior, simultaneous and missing notices. Release CI also checks the actual published register. These [nine examples](https://github.com/velella-sh/ebb/blob/main/conformance/vectors/publication.json) bring coverage to 52 of 52 IDs. |
| ELF-MATCH-05 | As in the earlier candidate report, unmodified Go exited on three invalid dates in `dates.json`. The patch returns the protocol error and keeps the adapter alive. |
| ELF-MATCH-01, ELF-MATCH-06 | Python now passes `alias-prefers-direct-rule`. Unmodified Go missed 13 `legacy-key-alias-*` cases with the stored rule on the canonical side. Try the reviewed pair in either direction after direct lookup. |
| ELF-MATCH-02 | Unmodified Python rejected Ubuntu's `18.04` in `generic-policy-distro`. The adapter translates this distribution label to `18.4.0` for comparison. This convention is specific to the Ubuntu example and leaves general SemVer parsing unchanged. |

These results describe the patched adapters only. Neither upstream repository was changed. The optional replacements profile ran on TypeScript only. The Go and Python revisions above lack that adapter capability, unlike the separate 0.2.2 branches tested earlier.

### Replay the candidate

Build Ebb at the linked candidate commit with `npm ci && npm run build`. Create a temporary directory with `candidate=$(mktemp -d)`. Run `node --experimental-strip-types tools/conformance/conformance-asset.ts "$candidate"`, verify the checksum and extract the archive there. Apply the linked patches in the respective clean reader checkouts with `git apply --unidiff-zero /path/to/go.patch` and `git apply /path/to/python.patch`. Build Go with `go build -o "$candidate/go-reader" ./cmd/ebb-conformance`. Set `PYTHONPATH` to the Python checkout's absolute `src` directory.

From Ebb, run the following for each reader. Set `SCHEMES` to `semver,npm,pep440,pypi` for Python, append `,golang` for Go, and append `,golang,maven,gem` to the Python list for TypeScript. Set `ADAPTER` to the executable Go binary, or an executable wrapper running `python3 /path/to/conformance_adapter.py` or `node dist/conformance/adapters/ebb-js.js`. For TypeScript add `replacements` to both lists.

```sh
profiles=historical-projection,ebb.prediction.v1,purl-aliases
for suite in matching events aliases dates predictions vers-edges extension-fields; do
  node dist/src/bin.js conformance consumer --schemes "$SCHEMES" --profiles "$profiles" \
    --vectors "$candidate/conformance/vectors/$suite.json" -- "$ADAPTER" || exit 1
done
```

## Before-oldest-line reader results

On 2026-12-27 UTC the three consumers ran the vectors in [Ebb commit `d62307c`](https://github.com/velella-sh/ebb/tree/d62307c35/conformance) locally, with Go 1.27.5 and Python 3.15.3. Go and Python were the commits pinned in the 0.2.7 table below, each with its adapter patch.

| Consumer | Passed | Failed | Outside selected schemes |
| --- | ---: | ---: | ---: |
| TypeScript | 118 | 0 | 0 |
| Go `c7afbda` with adapter patch | 107 | 0 | 6 |
| Python `a33d177` with adapter patch | 105 | 0 | 8 |

For [ELF-MATCH-08](https://velella.sh/ebb/spec/matching/#elf-match-08), all three passed `before-oldest-finished-line`, `prerelease-before-oldest-finished-line`, `semver-lower-prerelease-before` and `pep440-previous-epoch-outside`. TypeScript also passed `apk-exact-build-before-literal`, which Go and Python skip because `apk` is outside their schemes. Go ran the schemes `semver`, `npm`, `pep440`, `pypi` and `golang`, and Python the first four. Both used the core, `historical-projection`, `ebb.prediction.v1`, `purl-aliases` and `unmaintained` profiles. The [release reader action](https://github.com/velella-sh/ebb/blob/d62307c35/.github/actions/release-readers/action.yml) lists the replay commands.

## Report an incorrect claim

Report an incorrect claim to the implementation's issue tracker with the claim URL, implementation and suite versions, relevant vector IDs, and reproduction steps. If the problem is in the Ebb specification or suite, [file an Ebb issue](https://github.com/velella-sh/ebb/issues/new/choose) and link the affected requirement and vector. Claims are statements by the implementation's maintainers, supported by their test results.
