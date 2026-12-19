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

Ebb reads lifecycle declarations for npm and PyPI packages. The project maintainer owns the policy and dates. Ebb checks the declaration against the published package and runs the same machine gates as every other automatic rule before the dates become part of the dataset.

::include[_data/site-records/declarations-count.md]

## Submit a package

Use the [maintainer declaration guide](https://velella.sh/ebb/lifecycle-file/) to write and validate the declaration. Commit it with the release it describes, then use the [Declared lifecycle issue form](https://github.com/velella-sh/ebb/issues/new?template=declared-lifecycle.yml) to provide the registry, package name, public GitHub repository, and repository-relative declaration path. Common paths are `lifecycle.json`, `package.json`, and `pyproject.toml`.

For npm, the published package metadata must identify the GitHub repository and the full release commit. For PyPI, the project metadata must identify the source repository and the release tag must resolve to a commit. The weekly crawler builds its candidate list itself from the [popular package selections](https://github.com/velella-sh/ebb/tree/main/tools/importers/selection), the seed list and every project already in the index. A project without a valid declaration produces no rules, so adding a package needs no manual step.

## From declaration to dataset

1. **Discovery.** The importer reads the declaration at the commit for the latest published package release. It checks the standalone file and the applicable manifest when both exist.
2. **Gates.** Each release records three results: the declaration is at the full release commit and in the repository the package names (`release-commit`), that repository is not a fork or mirror (`repository`), and the declaration passes the schema and semantic checks (`schema`). A failed gate leaves no rule and the reason appears in the run summary.
3. **Promotion.** Dated milestones become rules with the pinned declaration file as the first source. Each rule passes the registry evidence gates, with one matching and one non-matching case, and is merged by the automatic pull request without a review step. A rule that fails a gate is not written. If a vendor or registry rule already covers the same range and event, the result is one rule with the declaration first and the other source second. A partial overlap stays out and the run summary records the disagreement.
4. **Withdrawal.** Each run re-reads every indexed project. When two runs on different days both read the release and find no declaration, the rules the declaration alone supported are retired through the same verified path as other automated removals. A fetch error never retires a rule.
5. **Release.** Promoted rules become available in a later [signed data release](https://velella.sh/ebb/data/). The directory below and its badges are rebuilt from `registry/declared.json` after each merge, and the weekly count of projects with a valid declaration is recorded in `metrics/declared/weekly.json`.

Declarations in a manifest (`package.json` or `pyproject.toml`) are validated and indexed, but only the standalone `lifecycle.json` has a source reader for the claim gate, so only it is promoted automatically.

## Weekly run records

The [weekly schedule](https://github.com/velella-sh/ebb/blob/main/.github/workflows/schedule.yml) runs the declaration importer through the [importer workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/importers.yml). The [13 December](https://github.com/velella-sh/ebb/pull/2112) and [16 December 2026](https://github.com/velella-sh/ebb/pull/2255) pull requests each recorded one valid project and zero promoted rules. The weekly project count includes previously reviewed declarations.

## Projects

The directory shows the index entries from the source revision of the signed data release used to build this site. Each row links to the exact declaration commit and the project's badge.

## Verifying candidates

The [candidate inventory](https://github.com/velella-sh/ebb/blob/main/tools/declared/candidates.json) records where projects publish their lifecycle policies. A policy alone does not establish a declaration. Record actual outreach in the [request ledger](https://github.com/velella-sh/ebb/blob/main/metrics/declared/outreach.json) with the project repository, request URL, date and state. The weekly tracker reads the recorded requests. After the upstream change merges, verify the published declaration before adding the project and its repository ID to the crawler.
