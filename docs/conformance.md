---
title: Lifecycle Format conformance
description: Check lifecycle producer documents and run consumer adapters against portable vectors.
layout: doc
permalink: /conformance/
---

Use the test suite to check an implementation against the [Ebb Lifecycle Format](https://velella.sh/ebb/spec/). Producers can validate one document. Consumers can connect their own adapter and compare its answers with the expected results.

## Check a producer document

Save the [Node.js registry source](https://raw.githubusercontent.com/velella-sh/ebb/v0.2.7/registry/nodejs.json)
as `registry.json` in the working directory. The producer command expects a
lifecycle document. The npm package stores a compact copy for the reader.

```sh
npm install @velella/ebb
npx ebb conformance producer registry.json
```

Use your own document path to test other outputs. The command checks the lifecycle schema and semantic requirements and reports failures with requirement identifiers and the implicated rule where available. Dates are compared with the current UTC day.

## Run the consumer suite

```sh
npx ebb conformance consumer --report ./results.json -- \
  node node_modules/@velella/ebb/dist/conformance/adapters/ebb-js.js
```

Replace `node` and its argument with your adapter command. Append any adapter options after `--`. Use `--schemes npm,maven` or `--profiles ebb.prediction.v1,historical-projection` before `--` to declare supported capabilities. An empty list skips vectors that require a capability in that dimension. The default runs every vector. The command prints a summary, writes a JSON report, and exits nonzero when a vector fails or the command cannot run.

For offline integration outside npm, download the `ebb-conformance` archive from [GitHub Releases](https://github.com/velella-sh/ebb/releases). Its README explains how to pass the same messages to your adapter from any runner. The [adapter protocol](https://github.com/velella-sh/ebb/blob/main/conformance/adapters/README.md) is line-delimited JSON.

The default suite includes boundary cases for SemVer, PEP 440 (`pypi`), Go and Maven, undated and historical cases, and canonical PURL aliases. The optional `replacements` profile compares the primary matched rule’s ordered targets and any target version ranges. To run just one vector file, pass `--vectors` with its path in the extracted archive.

Release CI runs the seven default vector files from the extracted archive using the CLI installed from the exact npm release tarball, then runs the `signed-distribution` vectors offline from the same archive. The release attaches the tested archive, checksum and attestation. See the [reader results](https://velella.sh/ebb/spec/conformance-claims/#022-candidate-reader-results) for the independent Go and Python runs.

## Signed distribution profile

The `signed-distribution` profile defines three adapter operations. `verify-bundle` checks the manifest and inline files. `verify-signature` checks detached Sigstore signatures on the captured release log. `update` decides whether to accept a verified incoming manifest or keep the cache. Replies include a decision and reason, plus the cache age for an offline hit.

Verify and extract the conformance archive in a clean project with the matching Ebb release installed from npm. Disconnect networking before running the suite. The adapter verifies signatures against the archived trust root and fixtures. Follow the [archive verification instructions](https://github.com/velella-sh/ebb/tree/main/conformance#consumers).

```bash
EBB_OFFLINE=1 ebb conformance consumer --profiles signed-distribution --vectors conformance/vectors/distribution.json -- node --experimental-strip-types conformance/adapters/ebb-js.ts
```

## Requirement coverage

The conformance archive includes `conformance/requirements.json`, with each specification requirement's normative sentences, conformance vectors, and named tests. Entries for publication requirements link them to the CI checks that apply.

`conformance/vectors/producer.json` includes valid and invalid registry, compatibility, and image-variant documents. Run each vector's document through `ebb conformance producer`. The expected answer records whether the document passes and, for an invalid document, the expected requirement ID.

`conformance/vectors/requirements.json` exercises evidence presentation, extensions, scoped removals, compatibility, and image tag and digest lookups. Select that file and the `spec-requirements` profile when running the bundled `requirements-js.mjs` adapter.
