---
title: "API stability and entry points"
description: "The five public Ebb contracts, how CI checks them, and how pre-1.0 deprecation works."
layout: doc
permalink: /api-stability/
---

## CLI aliases in 0.2.7

Ebb 0.2.7 deprecates four CLI aliases. Update scripts before 0.4.0 by replacing only the command name. Keep the arguments, flags and exit-code handling unchanged.

Ebb 0.3.1 removes the `replace`, `sources-of`, `status` and `freshness` aliases. Use `replacement`, `sources` and `data-status`. The [surface review](https://github.com/velella-sh/ebb/blob/main/api/surfaces.md) records the decisions for CLI, MCP, outputs and package imports.

## V1 retirement

Ebb 0.2.7 retires `ebb.data-bundle.v1` and the standalone `ebb.rule.v1` schema announced in 0.2.6.

- **Bundle producers** can omit the format or specify `format: "v2"`. Set a strictly increasing sequence for successive releases. Replace `DATA_BUNDLE_V1_SCHEMA_VERSION` with `DATA_BUNDLE_V2_SCHEMA_VERSION`.
- **Bundle readers** should refresh a v1 cache with the signed `ebb-data-<version>.json` (v2) and read `manifest.sequence`. Use Ebb 0.2.6 for historical v1 pins. [Distribution and signatures](https://velella.sh/ebb/spec/distribution/)
- **Rule validators** should migrate to [rule.v2.schema.json](https://github.com/velella-sh/ebb/blob/main/schemas/rule.v2.schema.json) inside `ebb.registry.v2`. Use `vers` for the affected range and declare the schema version on the registry.

The [deprecation register](https://github.com/velella-sh/ebb/blob/main/schemas/deprecations.json) lists the affected contracts. The static API at `/api/v1/` keeps its existing compatibility promise.

## Five public contracts

| Contract | What CI checks |
| --- | --- |
| Root TypeScript API | [The API Extractor report](https://github.com/velella-sh/ebb/blob/main/api/ebb.api.md) records exported names and signatures from `@velella/ebb`. `npm run api:check` fails if the build and checked-in report differ. |
| JSON schemas | [First-party schemas](https://github.com/velella-sh/ebb/tree/main/schemas) are compared to the stable release baseline by the existing schema compatibility job. Fixture tests validate command output using the published [result schema](https://github.com/velella-sh/ebb/blob/main/schemas/result.v1.schema.json) and [CLI output schemas](https://github.com/velella-sh/ebb/blob/main/schemas/cli-output.v1.schema.json). |
| CLI | [CLI snapshot](https://github.com/velella-sh/ebb/blob/main/api/cli.contract.json) records the dispatcher and aliases, parser flags, types, defaults, exit codes, and schema references for JSON output. Help wording is outside the snapshot. |
| MCP | [MCP snapshot](https://github.com/velella-sh/ebb/blob/main/api/mcp.contract.json) records tool names, input and structured output schemas, and resource URIs, MIME types, and JSON content schemas from the live registrations. Descriptions are outside the snapshot. |
| Package subpaths | [Subpath snapshot](https://github.com/velella-sh/ebb/blob/main/api/subpaths.contract.json) records the npm export map and runtime export names resolved under Node ESM from the packed package, including wildcard matches. It does not freeze subpath type signatures or implementation behavior. |

Run `npm run contracts` to refresh the CLI, MCP, and subpath snapshots together. The **Public contracts** CI job compares the PR snapshots to the base and shows each change; fixture tests also verify the generated snapshots independently. The one exception is the 0.3.1 subpath closure described below. The release check compares to the most recent earlier published stable package release reachable from the tag. A release with no snapshots serves as the bootstrap baseline for newly added snapshots.

Additive changes, such as a new optional CLI flag, pass the compatibility comparison. Removals (including aliases), incompatible changes, and changes the comparison cannot establish as additive are breaking. For these three snapshots, a break requires an exact `file` and JSON `pointer` in the [`contracts` section of the deprecation register](https://github.com/velella-sh/ebb/blob/main/schemas/deprecations.json). Commit the announcement with a description, replacement, `announcedIn`, and `removeIn`. The same entry must be present in that earlier published stable release, and the candidate's `package.json` version must be at least `removeIn`. The root report and JSON schemas keep their own checks.

## What the API report enforces

CI locks the root entry point (`"."` → [`src/index.ts`](https://github.com/velella-sh/ebb/blob/main/src/index.ts)) by running `npm run api:check` (`api-extractor run --print-api-report-diff`) against [`api/ebb.api.md`](https://github.com/velella-sh/ebb/blob/main/api/ebb.api.md).

What that check **does** enforce:

- All 17 public runtime exports and public type exported from `@velella/ebb`, plus their TypeScript signatures. Any unreviewed signature or export diff fails CI until `api/ebb.api.md` is updated in the same PR.

What that check **does not** promise:

- **Subpath types and signatures are outside the root report.** The separate subpath snapshot tracks runtime names.
- **No CommonJS support.** `require("@velella/ebb")` maps to [`src/cjs-error.cts`](https://github.com/velella-sh/ebb/blob/main/src/cjs-error.cts) and throws an explicit ESM-only error directing callers to dynamic `import("@velella/ebb")`.
- **Pre-`1.0` status.** While the package version is `0.x`, reviewed PRs can still update `api/ebb.api.md` when needed.
- **Field-level `@experimental` tags.** Inside `CheckResult` and `CheckMatch`, `asOf` and `daysLeft` carry `@experimental` JSDoc tags (see [Result model](result-model.md)) and may still evolve before `1.0`; API Extractor records their TypeScript types, not their runtime invariants.

## Root and manifest entry points

| Entry point | Classification | Locked by `api/ebb.api.md` | Exports & notes |
| --- | --- | --- | --- |
| `@velella/ebb` | Root public API (ESM only; `require` throws ESM-only error) | Yes | Runtime: `asOf`, `check`, `checkAll`, `checkRange`, `classifyPackageMaintenance`, `createEbb`, `decisionDiff`, `findFirstCleanVersion`, `oldLineIntroducers`, `openDependencyGraph`, `openLineIndex`, `preload`, `recent`, `replacementFor`, `replacementsFor`, `resolveTreeAtDate`, `rulesFor`, `sourcesOf`, `stale`, `supportedVersions`, `timeline`, `toICal`, `upcoming`. Public types are listed in the [API report](https://github.com/velella-sh/ebb/blob/main/api/ebb.api.md). |
| `@velella/ebb/package.json` | Package metadata | No | Static JSON [`package.json`](https://github.com/velella-sh/ebb/blob/main/package.json) via `"./package.json"`. |

## Official entry points

Only these paths import from the package. Everything else fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`, verified from the packed tarball by `tests/exports/pack.test.ts`. Apart from the root, they are **experimental** until `1.0`: their type signatures are not tracked by [`api/ebb.api.md`](https://github.com/velella-sh/ebb/blob/main/api/ebb.api.md).

| Entry point | What it provides |
| --- | --- |
| `@velella/ebb/browser`, `@velella/ebb/edge` | The root queries without Node.js built-ins. |
| `@velella/ebb/create` | `createEbb`, scoped instances. |
| `@velella/ebb/diff` | Comparing two data sets. |
| `@velella/ebb/mcp` | The MCP server. |
| `@velella/ebb/api` | The [static API](static-api.md) client. |
| `@velella/ebb/purl` | Package URLs, [VERS](vers.md) ranges and [PEP 440](pep440.md) specifiers. |
| `@velella/ebb/data` | Data source, status, [updates](freshness.md), bundles and [verification](verify.md). |
| `@velella/ebb/data/load` | `loadEcosystem`, `loadEcosystemSync`, `preload`, `purlToEcosystems`. |
| `@velella/ebb/data/ecosystems`, `@velella/ebb/data/ecosystems/<ecosystem>` | The ecosystem index, and one module per ecosystem exporting `rules`, `data` and `ecosystem`. |
| `@velella/ebb/forecast` | Forecasts, countdowns, as-of evaluation and [predictions](predict.md). |
| `@velella/ebb/registry` | Rule loading, validation and linting. |
| `@velella/ebb/registry/<file>.json` | The registry documents. |
| `@velella/ebb/sbom` | SBOM reading and annotation, [CLE and OpenEoX](read-cle-openeox.md). |
| `@velella/ebb/compat` | Compatibility tables (`bundledCompatibilityTables`), [image variants](image-variants.md) and [release metadata](formats/release-metadata.v1.md). |
| `@velella/ebb/lookup` | `lookupProduct`. |
| `@velella/ebb/domain` | Scan finding types. |
| `@velella/ebb/errors` | `EbbError`, `isCheckAllError`, `RulesForError`. |

## Closed subpaths in 0.3.1

0.3.1 removes the `"./*"` and `"./data/*"` exports without a deprecation window, because Ebb has not launched. Change these imports when you upgrade:

| Old subpath | Import from |
| --- | --- |
| `check`, `check-all`, `rules-for`, `replacement` | `@velella/ebb` (`isCheckAllError`, `RulesForError`: `/errors`) |
| `vers`, `vers/index`, `vers/pep440`, `purl-alias-data` | `/purl` |
| `data-source`, `data-status`, `data-update`, `data-bundle`, `data-signature`, `verify` | `/data` |
| `data/<ecosystem>` | `/data/ecosystems/<ecosystem>` |
| `countdown`, `as-of`, `min-support`, `predict` | `/forecast` |
| `rule-guards`, `rule-lint`, `bundled-rules`, `packed/compact-registry` | `/registry` |
| `cle`, `openeox`, `export/cle` | `/sbom` |
| `image-variants`, `release-metadata` | `/compat` |
| `version` | `@velella/ebb/package.json` |

Any other subpath is internal and has no replacement.

## Registry format in 0.2.5

Starting in 0.2.5, the ecosystem documents under `registry/*.json` inside the npm tarball use a compact format. Use `@velella/ebb/data/ecosystems/<ecosystem>` for full `data` and `rules` objects, or import `check()`, `checkAll()`, `rulesFor()`, and `sourcesOf()` from the package root. The static API and signed data releases continue to serve the full format.

## Conventions

- Use `purl` for component identity. `check` and `supportedVersions` use `purlOrName` because both also accept a product name.
- Pass a reference day as an option, for example `{ asOf: "2026-04-01" }`. `checkAll` takes one reference day for the whole batch. Its items carry `purl` and `version`.
- Use UTC calendar dates written as `YYYY-MM-DD`.
- A single lookup returns `null` when it finds nothing. A list lookup returns an empty array.
- Put arguments beyond identity and version in an options object.
- Use `For` for an operation on a component, such as `replacementFor`, `replacementsFor`, and `predictionForVersion`. Use `Of` when an operation takes an identifier or a component and returns one of its properties, such as `sourcesOf`, `baseImageOf`, `requirementsOf`, and `codenamesOf`.
- Only operations that may do network I/O use an asynchronous interface. Local queries are synchronous. `openLineIndex`, `openDependencyGraph`, their lookup methods, `resolveTreeAtDate` and `findFirstCleanVersion` use asynchronous browser decompression.
- Document each public type and its members, and use one current name for each type. List any older names in the deprecation table.

Build the declarations and run `node dist/tools/contracts/api-audit.js` for the Markdown inventory or add `--json` for structured output. The inventory includes experimental declarations, including the internal implementation of `supportedVersions` in `pick-version`.

## Lookup identity behavior

| Function | Canonical PURL | Product name | Invalid PURL | Unknown PURL |
| --- | --- | --- | --- | --- |
| `check` | Matched verdict | Matched verdict | `PurlError` | `no-data` verdict with no matches † |
| `rulesFor` | Rules | `PurlError` | `PurlError` | Empty list |
| `replacementFor` | Replacement | Replacement † | `PurlError` | `null` |
| `replacementsFor` | Replacements | Replacements † | `PurlError` | Empty list |
| `sourcesOf` | `EbbError` † | `EbbError` † | `EbbError` † | `EbbError` † |
| `supportedVersions` | Result with release lines | Result with release lines | `PurlError` | Result with no release lines † |

† The caller-facing exception is preserved during `0.x`. The table uses `pkg:npm/request`, `request`, `pkg:`, and an unknown npm package. `sourcesOf` accepts a rule ID such as `npm.package.request.deprecated`.

## Changes planned for 1.0

- `. openDependencyGraph: asynchronous local lookup` — use asynchronous range reads and browser decompression.
- `. resolveTreeAtDate: asynchronous local lookup` — traverse package catalogs through asynchronous graph reads.
- `. findFirstCleanVersion: asynchronous local lookup` — resolve one tree per release through asynchronous graph reads.
- `. openLineIndex: asynchronous local lookup` — keep it asynchronous while browsers inflate only asynchronously.
- `./image-variants codename: missing result` — use `null` for an unknown codename.
- `./image-variants codename: identity name` — document the distinct family-and-name input explicitly with the 1.0 interface.
- `./image-variants nextCodename: identity name` — document the distinct family-and-name input explicitly with the 1.0 interface.
- `. asOf: reference day` — review the positional day accepted by the historical-client factory.
- `. check: positional arguments` and `. check: reference day` — remove the deprecated positional overload only at a compatible release boundary.
- `. rulesFor: lookup suffix` — review the historical suffix for a lookup that only takes a package identity.
- `. sourcesOf: identity name` — review how the interface denotes its rule identifier and missing rules.
- `./compat firstSupporting: positional arguments` and `./compat supports: positional arguments` — move runtime filters into options if these interfaces are promoted.
- `./compat documentedSupport: positional arguments` — review the documented-support query when the evidence-resolution profile graduates.
- `./predict predictionForVersion: positional arguments` — move the prediction collection into options if the interface is promoted.
- `./verify verifyArtifactSignature: positional arguments` — review option grouping for explicit verification inputs.
- Keep the existing result envelopes for `check` and `supportedVersions` through `0.x`. Review the conventions for no-match envelopes before 1.0.
- Keep accepting product names in `replacementFor` and `replacementsFor`. Document this explicitly if these lookups adopt a uniform identity convention in 1.0.

## Deprecated in 0.2.2

Deprecated forms keep working through the release that deprecates them. A deprecation names its replacement and may be removed no earlier than the next release.

| Old form | Replacement | Earliest removal |
| --- | --- | --- |
| `check(purlOrName, version, asOf)` | `check(purlOrName, version, { asOf })` | 1.0 |
| `EbbInstance.check(purlOrName, version, asOf)` | `EbbInstance.check(purlOrName, version, { asOf })` | 1.0 |
| `Result` | `CheckResult` | 1.0 |
| `ResultMatch` | `CheckMatch` | 1.0 |
| `ResultEvent` | `CheckEvent` | 1.0 |
| `ResultStatus` | `CheckStatus` | 1.0 |

## Static JSON API (v1) stability promise

The static API hosted under `https://velella.sh/ebb/api/v1/` adheres to a strict additive-only contract:

1. **v1 only gains fields and endpoints.** Existing endpoints and field names will never be removed, renamed, or change type in `v1`.
2. **Backward-compatible evolution.** Additions (such as new optional metadata fields or new endpoints) may occur in minor releases without breaking existing consumers.
3. **Major version isolation.** Any breaking change or redesigned data shape will only ever be introduced under a new versioned base path (such as `/api/v2/`).
4. **Automated CI enforcement.** The shape of every v1 endpoint is locked by snapshot in `tests/static-api-compat.test.ts`. Any pull request that drops a field or endpoint fails CI.
