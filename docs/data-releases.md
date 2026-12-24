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

Week ending 2026-12-24, built from the GitHub Actions runs API and importer output.

| Pipeline | Runs | Success | Reruns | Median seconds |
| --- | ---: | ---: | ---: | ---: |
| accuracy-bench.yml | 1 | 100% | 0 | 112 |
| action-canary.yml | 1 | 100% | 0 | 235 |
| aliases.yml | 1 | 100% | 0 | 44 |
| alpine-branches.yml | 1 | 100% | 0 | 66 |
| archive-sources.yml | 1 | 100% | 0 | 70 |
| autopilot.yml | 5 | 80% | 0 | 20 |
| codeql.yml | 1 | 100% | 0 | 232 |
| conformance-asset.yml | 1 | 100% | 0 | 44 |
| contrib-merge.yml | 5 | 100% | 0 | 12 |
| coverage-report.yml | 1 | 100% | 0 | 68 |
| data-release.yml | 2 | 0% | 0 | 474 |
| declare-outreach.yml | 1 | 100% | 0 | 20 |
| deploy-site.yml | 4 | 50% | 0 | 1270 |
| fuzz.yml | 1 | 100% | 0 | 33 |
| hex-retirements.yml | 1 | 100% | 0 | 46 |
| importers.yml | 4 | 0% | 0 | 16075 |
| jsr-recovery.yml | 2 | 100% | 0 | 73 |
| mutation.yml | 3 | 66.7% | 0 | 327 |
| pipeline-health.yml | 5 | 40% | 0 | 1223 |
| precision.yml | 1 | 100% | 0 | 167 |
| quickstart-time.yml | 1 | 0% | 0 | 913 |
| release-prepare.yml | 1 | 0% | 0 | 52 |
| release-signatures.yml | 6 | 66.7% | 0 | 88 |
| release-verify.yml | 4 | 75% | 3 | 272 |
| release.yml | 4 | 75% | 2 | 545 |
| renovate-e2e.yml | 1 | 100% | 0 | 81 |
| rhel-appstreams.yml | 1 | 100% | 0 | 51 |
| schedule.yml | 7 | 71.4% | 0 | 838 |
| scorecard-watch.yml | 1 | 100% | 0 | 23 |
| scorecard.yml | 1 | 100% | 0 | 46 |
| tide-report.yml | 1 | 100% | 0 | 9 |
| ubuntu-esm.yml | 1 | 100% | 0 | 143 |

Automatic fixes this week: 0.

Importers switched off:

- `actions-archived`: unknown failure
- `php-2`: unknown failure
- `rust-2`: unknown failure
<!-- pipeline-health:end -->
