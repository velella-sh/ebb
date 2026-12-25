---
title: Maintenance evidence across package registries
description: Sources, thresholds and coverage for Ebb's optional maintenance observations.
layout: doc
permalink: /unmaintained-evidence/
---

`check()` and public rule pages show repository archive flags, explicit registry abandonment and publication inactivity. Each observation links to its source and records the UTC day it was retrieved. The lifecycle verdict still comes from lifecycle rules. For example, PyPI can list `peppercorn` as active while its last published file is old enough for Ebb to report low-confidence inactivity.

## Source matrix

An archive check needs a verified package-to-repository link. Go modules and GitHub Actions name their repository. For npm, PyPI, Packagist and crates.io, the registry metadata must declare the repository under its current name and a manifest in it must name the package. Anything else stays unknown, so renamed or transferred repositories, forks that kept upstream metadata and unlisted monorepo members give no archive signal. The coverage report lists these as `unverifiedLinks`, and the [labelled cases](https://github.com/velella-sh/ebb/blob/main/tests/fixtures/repository-links.json) cover each shape. The repository must report its own archive state. General deprecation, removal, quarantine and yanking flags do not establish package-wide abandonment.

| Ecosystem | Repository archive | Registry abandonment | Publication inactivity |
| --- | --- | --- | --- |
| npm | GitHub archive flag for a repository linked by the packument | The npm deprecation field is version-scoped and supplies no general abandonment flag | Version publication timestamps in the full npm packument. The `modified` timestamp is excluded. |
| PyPI | Optional when a verified project link identifies the source repository | The Simple Index `project-status.status: archived` marker | Upload timestamps in the complete Simple Index project file list |
| Maven Central | Optional when the project POM identifies the repository | No package-wide flag in the Central source inspected | Artifact publication timestamps in complete Central version search results |
| NuGet | Optional when trusted package metadata identifies the repository | Version-specific deprecation reasons do not establish abandonment | Registration `published` timestamps for listed versions. The unlisted sentinel is excluded. |
| Packagist | GitHub archive flag for the repository linked by Packagist | Consistent package-wide `abandoned` flag, using the Packagist detector | Package version time can describe a VCS commit. A registry publication inventory was unavailable. |
| Go modules | GitHub archive flag when the verified module maps to that repository | A `Deprecated:` comment does not establish abandonment by the registry | Go proxy `Time` describes the upstream revision. A publication inventory was unavailable. |
| crates.io | Optional when crates.io metadata identifies the repository | Crate yanks are version-specific. RustSec is a separate advisory source. | Registry version `created_at` values from a complete version inventory |
| GitHub Actions | Repository API archive flag for the verified action repository | GitHub Actions has no separate registry abandonment flag in the inspected source | Published, non-draft GitHub releases. Tag and commit timestamps are excluded. |

The importer uses a 730-day inclusive threshold measured in UTC calendar days against the most recent publication in the selected inventory, including prereleases. If a timestamp is missing or invalid, that source cannot establish inactivity. On a query with `asOf`, Ebb returns only observations available by that day. A newer snapshot is needed to identify resumed publishing or a newly reached threshold.

## Refresh the observations

The capture contains the inspected source fields for a sample across all eight ecosystems. The competitor catalog supplies identity mappings and coverage counts. The source links in the capture supply the evidence. [Reviewed capture](https://github.com/velella-sh/ebb/blob/main/importer-evidence/unmaintained/2026-12-20.json) · [Coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/unmaintained.json)

Download the current [full product catalog](https://endoflife.date/api/v1/products/full), refresh the source extracts from their URLs and record the observation date. The replay command reports the scores and unavailable sources. Pass `--write` to update the reviewed package observations in their registries.

```sh
npm run build --silent
node dist/tools/importers/unmaintained.js \
  --capture importer-evidence/unmaintained/2026-12-20.json \
  --catalog /path/to/products.json
```

The sample is a coverage baseline. An omitted package or signal is an absence of evidence in this dataset.
