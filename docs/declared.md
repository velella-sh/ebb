---
title: Projects with lifecycle declarations
description: Submit a maintainer declaration and learn how Ebb reviews its lifecycle dates.
layout: list
permalink: /declared/
list:
  collection: declarations
  sort: component
  fields: [component, source, badge, dataVersion]
  columns:
    - field: component
      label: Project
    - field: source
      label: Upstream declaration
      kind: url
    - field: badge
      label: Lifecycle badge
      kind: url
    - field: dataVersion
      label: Data version
---

Ebb can review lifecycle declarations for npm and PyPI packages. The project maintainer owns the policy and dates. Ebb checks the declaration against the published package and reviews the evidence before it becomes part of the dataset.

::include[_data/site-records/declarations-count.md]

## Submit a package

Use the [maintainer declaration guide](https://velella.sh/ebb/lifecycle-file/) to write and validate the declaration. Commit it with the release it describes, then use the [Declared lifecycle issue form](https://github.com/velella-sh/ebb/issues/new?template=declared-lifecycle.yml) to provide the registry, package name, public GitHub repository, and repository-relative declaration path. Common paths are `lifecycle.json`, `package.json`, and `pyproject.toml`.

For npm, the published package metadata must identify the GitHub repository and the full release commit. For PyPI, the project metadata must identify the source repository and the release tag must resolve to a commit. Maintainers review submissions before adding packages to the [candidate list](https://github.com/velella-sh/ebb/blob/main/tools/importers/declared-candidates.ts).

## From declaration to dataset

1. **Discovery.** The importer reads the declaration at the commit for the latest published package release. It checks the standalone file and the applicable manifest when both exist.
2. **Validation.** Ebb checks the component identity, dates, and version ranges. Conflicting forms or invalid declarations do not produce new rules. A declaration with only a CLE link is recorded in the draft notes.
3. **Review.** Dated milestones can produce draft rules with the declaration file as evidence. If a candidate rule overlaps reviewed vendor evidence, the importer holds it for a maintainer to review. A maintainer decides which changes to merge.
4. **Release.** Approved rules become available in a later [signed data release](https://velella.sh/ebb/data/). A submission alone does not set a publication date. When enabled, the weekly crawler opens a draft pull request for changes that need review.

## Reviewed projects

The directory shows reviewed entries from the source revision of the signed data release used to build this site. Each row links to the exact declaration commit and the project's badge.

## Maintainer candidate review

The [candidate inventory](https://github.com/velella-sh/ebb/blob/main/tools/declared/candidates.json) records where projects publish their lifecycle policies. A policy alone does not establish a declaration. Record actual outreach in the [request ledger](https://github.com/velella-sh/ebb/blob/main/metrics/declare-outreach.json) with the project repository, request URL, date and state. The weekly tracker reads the recorded requests. A merged upstream pull request triggers an Ebb review before a maintainer adds the project and its repository ID to the crawler.
