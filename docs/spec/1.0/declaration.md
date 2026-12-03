---
title: Maintainer lifecycle declarations
description: The Lifecycle Format profile for project-maintained dates and support policy.
layout: doc
permalink: /spec/1.0/declaration/
---

Maintainers usually know their support dates before downstream inventories do. A small version-controlled declaration lets a producer use the project's own file as evidence and gives its maintainers a way to correct a date in the same repository.

A CLE feed describes lifecycle events and works well when one is already published. A supported-versions table in `SECURITY.md` is useful to people but has no common range or date syntax. npm `engines` and Python `requires-python` constrain compatible runtimes. endoflife.date pages are separate, maintained product records. A declaration requires only a file or manifest field and retains a link to an existing CLE feed. [CLE 1.0.0](https://ecma-tc54.github.io/ECMA-428/) · [npm engines](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#engines) · [Python project metadata](https://packaging.python.org/en/latest/specifications/pyproject-toml/#requires-python) · [endoflife.date products](https://endoflife.date/)

## Format

### ELF-DECLARATION-01

A standalone declaration MUST be a JSON object with the canonical `$schema` URL and a canonical, unversioned `component` PURL with no qualifiers or subpath. It MAY carry `policy`, an HTTPS URL, and `contact`, a nonempty public contact string. The profile defines all allowed properties.

### ELF-DECLARATION-02

An inline timetable MUST contain one or more `lines`. Each line MUST use a canonical `versions` VERS range and contain at least one milestone. `released` carries a release's exact `version` within the range and its UTC `date`. The remaining properties are `endOfActiveSupport`, `endOfSupport`, `endOfExtendedSupport`, and `endOfLife`. The first three identify the end of active, standard, and separately offered extended programs. When used in this profile, `endOfLife` represents a terminal boundary that includes the end of distribution. Calendar dates MUST be valid UTC days in `YYYY-MM-DD` form.

### ELF-DECLARATION-03

A support or end-of-life milestone MUST be a day string or an object containing exactly `date` and `planned: true`. A planned date comes from a maintainer and can change. A model's estimate belongs in the [prediction profile](https://velella.sh/ebb/spec/1.0/predictions/). A `released` milestone records a release that already happened.

```json
{
  "$schema": "https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json",
  "component": "pkg:generic/example-tool",
  "policy": "https://example.org/support",
  "contact": "support@example.org",
  "lines": [
    {
      "versions": "vers:semver/>=2.0.0|<3.0.0",
      "released": { "version": "2.0.0", "date": "2025-01-15" },
      "endOfActiveSupport": "2026-01-15",
      "endOfSupport": { "date": "2026-12-01", "planned": true },
      "endOfExtendedSupport": "2027-06-01",
      "endOfLife": { "date": "2027-06-01", "planned": true }
    }
  ]
}
```

## Embedded forms and discovery

### ELF-DECLARATION-04

An npm `package.json` MAY supply `lifecycle` as an embedded object or a relative path to a standalone JSON declaration. A Python `pyproject.toml` MAY use `[tool.lifecycle]` with `[[tool.lifecycle.lines]]`. Embedded objects MUST omit `$schema` and `component`. A reader MUST derive the canonical `pkg:npm` PURL from `name`, or the canonical `pkg:pypi` PURL from `[project].name`. Scoped npm packages use percent-encoded `%40`, and PyPI names normalize runs of hyphens, underscores and periods to one hyphen. npm file references MUST be local JSON paths relative to their manifest and confined to that package directory, with no traversal, URI, query or fragment. The referenced standalone component MUST match the manifest-derived identity.

```json
{
  "name": "@example/tool",
  "lifecycle": {
    "lines": [
      { "versions": "vers:npm/>=2.0.0|<3.0.0", "endOfSupport": "2026-01-15" }
    ]
  }
}
```

```json
{ "name": "@example/tool", "lifecycle": "./lifecycle.json" }
```

```toml
[project]
name = "Example_Tool"
version = "2.0.0"

[tool.lifecycle]
policy = "https://example.org/support"

[[tool.lifecycle.lines]]
versions = "vers:pypi/>=2.0|<3.0"
endOfLife = { date = "2027-06-01", planned = true }
```

### ELF-DECLARATION-05

A reader MUST check repository-root `lifecycle.json` before the applicable manifest at the same commit. When both forms exist for the same project, compare the standalone documents after deriving their schema and identity. Equivalent documents are one declaration. Conflicting documents MUST be reported as an error without choosing a winner. For example, an embedded npm date of `2026-01-15` conflicts with a root declaration for the same package and line dated `2026-02-15`. An invalid declaration or missing referenced file is an error. When neither source declares a timetable or a CLE link, the result is absent.

These profiles cover npm and Python manifests. Possible future profiles include `Cargo.toml`, `go.mod` and `pom.xml`.

### ELF-DECLARATION-06

A maintainer MAY point to its own existing CLE feed with `cle`, an HTTPS URL for a document or index. A declaration MUST have either `cle` or `lines`. A reader MUST preserve the CLE pointer and verify the referenced component identity before importing any feed dates.

```json
{
  "$schema": "https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json",
  "component": "pkg:generic/example-tool",
  "cle": "https://example.org/lifecycle.cle.json"
}
```

## Conversion

### ELF-DECLARATION-07

A producer converting declared dates to Ebb rules MUST use `component` as `purl`, the line's `versions` as `vers`, the declared day as `deadline`, and the contributing file URL pinned to a full commit as its source. Use `provenance.method: upstream`, the real observation and review days, and the actual reviewer. Reuse an existing rule identity when updating the same claim. A new reviewable draft can derive its identity from the component, range, and milestone name so a date correction can retain the ID.

| Declared field | Ebb rule projection |
| --- | --- |
| `released` | Release evidence. The [core event vocabulary](https://velella.sh/ebb/spec/1.0/events/) has no release event, so keep this milestone in the declaration and CLE. |
| `endOfActiveSupport` | `end-of-active-support` |
| `endOfSupport` | `end-of-support` on or after the boundary. Keep a future standard-support day in the declaration and CLE until the boundary. |
| `endOfExtendedSupport` | `end-of-extended-support` |
| `endOfLife` | `scheduled-end-of-life` with low severity before the boundary, then `end-of-life` after review on or after it. |

An unmarked primary-source date has `confidence: confirmed`. A date marked planned has `confidence: likely` with a note that identifies the maintainer's plan. For example, an observed planned end of life on `2027-06-01` yields a low-severity scheduled rule with the declared deadline and likely confidence. If the declaration disagrees with overlapping reviewed vendor evidence, the conflict MUST be reported for review before any existing rule is changed.

### ELF-DECLARATION-08

A CLE conversion MUST preserve the component, milestone, range or exact version, and effective day. Encode days at UTC midnight. Use the actual publication timestamp for `published` and `updatedAt`, assign integer event IDs in stable input order for the initial document, and serialize events in descending ID order. Keep previously published event identities when maintaining a feed.

| Declared field | CLE event |
| --- | --- |
| `released` | `released` with the exact `version`. |
| `endOfActiveSupport` | `endOfSupport` with `supportId: active`. |
| `endOfSupport` | `endOfSupport` with `supportId: standard`. |
| `endOfExtendedSupport` | `endOfSupport` with `supportId: extended`. |
| `endOfLife` | `endOfLife` for the terminal boundary. |

Support events carry `versions: [{ "range": "<VERS>" }]` and reference the corresponding `definitions.support` program. Include `policy` as the program URL when supplied. CLE carries future effective dates and the support boundaries. The source declaration remains the record of its explicit `planned` flag and `contact`, which CLE has no fields for.

The [fixture set](https://github.com/velella-sh/ebb/tree/main/examples/declaration) supplies standalone JSON, npm, and Python declarations with their expected Ebb and CLE outputs. [Declaration JSON Schema](https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json) · [CLE Schema](https://tc54.org/schemas/cle/cle-1.0.0.schema.json)
