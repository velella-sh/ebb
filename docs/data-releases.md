---
title: Signed lifecycle data releases
description: Published Ebb lifecycle data releases and associated verification assets.
permalink: /data-releases/
layout: list
list:
  collection: data-releases
  sort: createdAt desc
  fields: [title]
  columns:
    - field: title
      label: Release
---

Follow signed data releases by [RSS](https://velella.sh/ebb/feed.xml) or [Atom](https://velella.sh/ebb/atom.xml).

<!-- pipeline-health:start -->
## Pipeline health

Week ending 2026-12-16, built from the GitHub Actions runs API and importer output.

| Pipeline | Runs | Success | Reruns | Median seconds |
| --- | ---: | ---: | ---: | ---: |
| action-canary.yml | 1 | 100% | 0 | 187 |
| aliases.yml | 1 | 100% | 0 | 38 |
| archive-sources.yml | 1 | 100% | 0 | 294 |
| codeql.yml | 1 | 100% | 0 | 126 |
| data-release.yml | 1 | 0% | 0 | 492 |
| declare-outreach.yml | 1 | 100% | 0 | 23 |
| deploy-site.yml | 1 | 100% | 0 | 759 |
| fuzz.yml | 1 | 100% | 0 | 27 |
| importers.yml | 3 | 0% | 0 | 11514 |
| pipeline-health.yml | 1 | 100% | 0 | 336 |
| quickstart-time.yml | 1 | 0% | 0 | 111 |
| release-signatures.yml | 3 | 0% | 0 | 57 |
| renovate-e2e.yml | 1 | 100% | 0 | 51 |
| reverify.yml | 3 | 100% | 0 | 228 |
| scorecard-watch.yml | 1 | 100% | 0 | 35 |
| scorecard.yml | 1 | 100% | 0 | 49 |
| sources.yml | 3 | 100% | 0 | 368 |
| tide-report.yml | 1 | 100% | 0 | 10 |
| vendor-drift.yml | 1 | 100% | 0 | 207 |

Automatic fixes this week: 0.

Importers switched off:

- None.
<!-- pipeline-health:end -->
