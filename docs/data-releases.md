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

Week ending 2026-12-22, built from the GitHub Actions runs API and importer output.

| Pipeline | Runs | Success | Reruns | Median seconds |
| --- | ---: | ---: | ---: | ---: |
| accuracy-bench.yml | 1 | 100% | 0 | 94 |
| action-canary.yml | 1 | 100% | 0 | 235 |
| aliases.yml | 1 | 100% | 0 | 38 |
| archive-sources.yml | 2 | 100% | 0 | 294 |
| autopilot.yml | 3 | 66.7% | 0 | 23 |
| codeql.yml | 1 | 100% | 0 | 232 |
| conformance-asset.yml | 1 | 100% | 0 | 44 |
| contrib-merge.yml | 3 | 100% | 0 | 11 |
| coverage-report.yml | 1 | 100% | 0 | 68 |
| data-release.yml | 3 | 0% | 0 | 474 |
| declare-outreach.yml | 1 | 100% | 0 | 20 |
| deploy-site.yml | 3 | 66.7% | 0 | 759 |
| fuzz.yml | 1 | 100% | 0 | 33 |
| importers.yml | 6 | 0% | 0 | 12668 |
| jsr-recovery.yml | 2 | 100% | 0 | 73 |
| mutation.yml | 3 | 66.7% | 0 | 327 |
| pipeline-health.yml | 6 | 66.7% | 0 | 577 |
| precision.yml | 1 | 100% | 0 | 167 |
| quickstart-time.yml | 1 | 0% | 0 | 111 |
| release-prepare.yml | 1 | 0% | 0 | 52 |
| release-signatures.yml | 6 | 33.3% | 0 | 77 |
| release-verify.yml | 2 | 100% | 2 | 272 |
| release.yml | 4 | 75% | 2 | 545 |
| renovate-e2e.yml | 1 | 100% | 0 | 81 |
| reverify.yml | 2 | 100% | 0 | 248 |
| schedule.yml | 6 | 50% | 0 | 838 |
| scorecard-watch.yml | 1 | 100% | 0 | 23 |
| scorecard.yml | 1 | 100% | 0 | 46 |
| sources.yml | 2 | 100% | 0 | 431 |
| tide-report.yml | 1 | 100% | 0 | 9 |
| vendor-drift.yml | 1 | 100% | 0 | 207 |

Automatic fixes this week: 0.

Importers switched off:

- `actions-archived`: unknown failure
- `php-2`: unknown failure
- `rust-2`: unknown failure
<!-- pipeline-health:end -->
