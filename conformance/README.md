# Ebb Lifecycle Format conformance suite

The vectors cover the core matching and event requirements and the optional prediction profile in the [Ebb Lifecycle Format](https://velella.sh/ebb/spec/). The archived schemas describe the producer's input. Vector expectations come from the cited normative requirements, using synthetic lifecycle evidence.

## Read a vector

Each vector names its normative requirements in `spec`, supplies inline `rules`, and sets a `query` with `purl`, `version` and a UTC `asOf` day. `historical: true` requests historical projection. `expected` specifies the coverage status, primary event and deadline, ordered rule IDs, and, for the optional prediction profile, a separate estimate or `null`.

For example, `upper-bound-exclusive` asks about version `2.0.0` of a known package whose affected range ends immediately before `2.0.0`. Its expected status is `no-match`. `unknown` means there is no visible rule for that identity. Neither status claims that the package is supported. `schemes` and `profiles` declare capabilities a runner can use to skip vectors that its adapter cannot answer.

The `matching.json`, `events.json`, `predictions.json`, `aliases.json`, `vers-edges.json`, `dates.json` and `replacements.json` arrays use `vector.schema.json`. A matching or VERS-edge vector may carry `reason: "before-oldest-line"` with status `unknown` when the version sorts before the oldest finished line and no rule matches. The VERS edge vectors link to the relevant VERS specification section in `versSpec`. The date vectors cover missing deadlines, the inclusive historical deadline, leap days, visibility on the observation day and malformed `asOf` input. Historical vectors require `historical-projection`, the optional mode that derives an effective event for a selected day. Prediction vectors require `ebb.prediction.v1`. Alias vectors require `purl-aliases` and supply the reviewed canonical and stored PURL pairs. An affected match reached through an alias includes `matchedVia: "alias"`. Replacement vectors require `replacements` and return the primary matched rule’s ordered `{purl, kind, vers?}` targets. A chain vector returns the immediate target, and a match with no structured replacements returns an empty list. The older `compat.json`, `image-variants.json` and `predict.json` files use their original profile fixture formats.

The source checkout and release archive carry the optional maintainer-declaration profile in `declaration.json` and use the same vector schema. A request carries a `declaration` object with the input form, parsed document and optional repository-root declaration or relative file map. Conversion vectors also supply observation, review and publication evidence. The expected response is absent, invalid with a specification requirement ID, or valid with the rule and CLE projections when requested. Use a declaration-capable adapter with `--vectors conformance/vectors/declaration.json` from the extracted archive.

`cpe/vectors.json` exercises [Ebb's CPE 2.3 input](../docs/identifiers.md#cpe-23-input).
Each request supplies a `cpe` and may include `rules`. Responses include the resolved
`purl` and concrete `version` when available and `matchedRuleIds` when the request
supplies rules. The release job replays these vectors with the installed TypeScript
package and with the Go and Python conformance adapters using the pinned readers.
The Go and Python adapters load the alias registry from the installed package.

To compare the vectors with the lifecycle shapes used in a checkout, run `npm run build --silent` and then `node dist/tools/conformance/edge-inventory.js` from the repository root.

## Maintenance evidence profile

`vectors/unmaintained.json` uses the standard consumer protocol with the `unmaintained` profile. Each request can supply package-wide `unmaintained` rows and rule-scoped `unmaintainedEvidence`. The expected reply adds `unmaintainedEvidence` only when a visible observation applies. The TypeScript adapter and the pinned Go and Python release readers replay the same vectors.

## Scale profile

`profiles/scale.json` defines the `scale` profile: a deterministic 100,000-rule dataset and 1,000 sampled vectors. The release asset job uses the same seeded generator as the size projections in `bench/fixtures/synthetic.ts`. Only the profile definition is committed. The archive carries one registry per ecosystem and `profiles/scale/vectors.json`. Each vector gives a `query` and the `expected` status, event, deadline and matched rule ID. Load every registry, answer each query and compare.

### Published scale check

For [release acceptance](https://github.com/velella-sh/ebb/issues/2239), use the signed conformance archive from the target release. Set `EBB_SCALE_DIR` to the absolute path of its extracted `conformance/profiles/scale` directory. From the respective reader checkouts, run

- Go — `go test -count=1 -v -run '^TestScale$' .`
- Python — `PYTHONPATH=src python3 -m unittest discover -s tests -p test_parity.py -v`

Confirm that the scale tests ran, loaded 100,000 rules and checked 1,000 vectors. Record the tag, archive digest, reader commits, load and query times, and outcomes in `metrics/size/readers.json`. Link that record in the release verification report.

## Producers

Validate documents against `schemas/lifecycle/document.schema.json` and resolve its references by `$id` using the schemas supplied in the archive. Also apply the semantic requirements in the specification. Ebb users can run `ebb conformance producer <file>` for both layers of checks.

## Consumers

Extract the release archive and read [the adapter protocol](adapters/README.md). A runner can use any language or standard-library JSON implementation. For a single vector, the commands below send the protocol request and print the expected answer separately. Replace `./your-adapter` with the adapter for your implementation.

```sh
jq -c '.[0] | del(.expected)' conformance/vectors/matching.json | ./your-adapter
jq -c '.[0].expected' conformance/vectors/matching.json
```

Compare the JSON objects without regard to object-key order and preserve list order. The Ebb CLI automates these comparisons for the full suite and emits a report for CI.

Verify the downloaded release asset before extraction:

```sh
version=0.2.1 # the Ebb release that published the asset
sha256sum --check "ebb-conformance-$version.tar.gz.sha256"
gh attestation verify "ebb-conformance-$version.tar.gz" --repo velella-sh/ebb
```

## SBOM lifecycle profile

The optional `vectors/sbom.json` suite covers the [SBOM lifecycle profile](https://velella.sh/ebb/spec/mapping/#sbom-lifecycle-profile) for CycloneDX 1.6, SPDX 2.3 and SPDX 3.0.1. In an `enrich` vector, the input is a document, an inline rule set and the clock timestamp. The expected answer is the complete enriched document. A `read` vector supplies an enriched document and expects an array of rule IDs, evidence URLs and optional replacements. The source checkout and the released conformance archive carry these optional vectors and their JavaScript adapter.

```sh
ebb conformance consumer --profiles sbom-lifecycle --vectors conformance/vectors/sbom.json -- node --experimental-strip-types conformance/adapters/sbom-js.ts
```

## Signed distribution profile

`vectors/distribution.json` uses `distribution-vector.schema.json`. Its independent inputs exercise three operations: `verify-bundle` checks the format and the integrity of inline bundle files, `verify-signature` authenticates a real release log using pinned local fixtures, and `update` checks the decision for an already verified manifest against a cached one. A reply gives the `decision` and `reason`, and includes `ageDays` for an offline cache hit. These operations need no network access.

Verify the archive before extraction and install the matching Ebb release from npm in the same project. Disconnect networking before running the profile. A complete run reports one pass per vector and zero failures or skips.

```bash
EBB_OFFLINE=1 ebb conformance consumer --profiles signed-distribution --vectors conformance/vectors/distribution.json -- node --experimental-strip-types conformance/adapters/ebb-js.ts
```

[Fixture provenance and regeneration](fixtures/distribution/README.md)

## PEP 440 specifier vectors

`vectors/pep440-specifiers.json` is a standalone suite for matching a Python version against a PEP 440 specifier set. It has a `reference` object naming the `packaging` release and a `vectors` array. Each vector supplies a `version` and a `specifier`, and `expected` is `true`, `false`, or `"invalid"` when the reference rejects the specifier. A version that is not valid PEP 440 matches nothing. The suite does not use the adapter protocol. Call your matcher once per vector and compare the three outcomes. [The PEP 440 page](https://velella.sh/ebb/pep440/) has a runnable script for the Ebb package.

## Version range vectors

`vectors/range.json` is a standalone suite for judging a declared VERS range against lifecycle rules. Each vector gives a synthetic `purl`, a declared `range` and the `vers` of each rule on that package. `expected.status` is `affected` when the rules together cover the whole range, `partly-affected` when they cover some of it, `unaffected` when they cover none of it, and `no-data` when there is no rule or a rule orders versions differently from the range. `expected.overlaps` lists, for each matching rule, whether it covers the range alone (`full`) or not (`partial`). The suite does not use the adapter protocol.

## Requirement coverage

The release archive includes `requirements.json`. It lists every requirement's chapter, normative sentences, vectors, and named tests. Publication requirements cite their CI checks with reasons. In a source checkout, `npm run build` then `node dist/tools/spec/requirements.js` regenerates the map.

`vectors/producer.json` uses `producer-vector.schema.json`. Write a vector's `document` to a JSON file and run `ebb conformance producer <file>`. A valid document exits successfully. An invalid document exits with a diagnostic under the cited requirement ID. Registry documents receive structure and rule checks. Compatibility and image-variant tables receive their profile schema checks.

`vectors/requirements.json` uses `requirement-vector.schema.json` and retains the line-delimited consumer protocol. It covers evidence display, unrecognized extensions, scoped API removals, compatibility results, and exact image lookups. Run `vectors/evidence.json` with the same profile to verify the three gate-derived confidence levels. The image vectors use the bundled image-variant table. Run these vectors with the JavaScript adapter from an installed Ebb package.

```sh
ebb conformance consumer --profiles spec-requirements --vectors conformance/vectors/requirements.json -- node --experimental-strip-types conformance/adapters/requirements-js.ts
```

### Publication checks

`vectors/publication.json` contains process examples independent of the consumer protocol. Compare each `input.address` with the canonical specification URL, classify each pair of JSON Schemas (`before` and `after`) under the same wire identifier, or check whether `announcedIn` is in the published package versions and strictly precedes `replacedIn`. A null announcement means no notice. Compare the resulting object with `expected`. These examples supplement the release checks against real tags and their deprecation registers.

## Framework families

`fixtures/frameworks/vectors.json` uses the ordinary consumer protocol and `vector.schema.json`. It includes primary packages and co-versioned members from the framework registry, a known package outside the affected range, and an independent package with no data. Run it from a clean directory with the extracted conformance suite and the installed package:

```sh
ebb conformance consumer --vectors conformance/fixtures/frameworks/vectors.json -- node --experimental-strip-types conformance/adapters/ebb-js.ts
```

The [AI model vectors](fixtures/ai-models/vectors.json) check literal model IDs, provider and region scope, an explicitly named alias and a published successor. The installed-package test also checks the real shutdown calendar.

The shared [stranded package vectors](../tests/stranded/vectors.json) exercise the installed
TypeScript `check()`, the installed CLI's JSON and candidate rule pages, including the absence
of the flag on compatible and undeclared releases. The release check passes the vector file and
the installed `dist/src/bin.js` to `node --experimental-strip-types tests/stranded/reader.ts`.
