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

Week ending 2026-12-29, built from the GitHub Actions runs API and importer output.

| Pipeline | Runs | Success | Reruns | Median seconds |
| --- | ---: | ---: | ---: | ---: |
| accuracy-bench.yml | 1 | 100% | 0 | 112 |
| action-canary.yml | 1 | 100% | 0 | 181 |
| alpine-branches.yml | 1 | 100% | 0 | 66 |
| archive-sources.yml | 1 | 100% | 0 | 75 |
| autopilot.yml | 5 | 80% | 0 | 20 |
| ci.yml | 3 | 100% | 0 | 966 |
| contrib-merge.yml | 5 | 100% | 0 | 12 |
| data-release.yml | 7 | 28.6% | 0 | 822 |
| declare-outreach.yml | 1 | 100% | 0 | 26 |
| deploy-site.yml | 5 | 60% | 0 | 906 |
| fuzz.yml | 1 | 100% | 0 | 55 |
| hex-retirements.yml | 1 | 100% | 0 | 46 |
| importers.yml | 13 | 15.4% | 3 | 12289 |
| mutation.yml | 1 | 0% | 0 | 407 |
| npm-ranked.yml | 2 | 50% | 0 | 5356 |
| pipeline-health.yml | 3 | 0% | 0 | 1235 |
| precision.yml | 11 | 100% | 0 | 262 |
| quickstart-time.yml | 3 | 0% | 1 | 913 |
| quickstarts.yml | 2 | 50% | 0 | 91 |
| registry-crawl.yml | 1 | 0% | 0 | 3699 |
| release-prepare.yml | 1 | 0% | 0 | 62 |
| release-signatures.yml | 4 | 100% | 0 | 93 |
| release-verify.yml | 4 | 75% | 1 | 332 |
| renovate-e2e.yml | 1 | 100% | 0 | 104 |
| rhel-appstreams.yml | 1 | 100% | 0 | 51 |
| schedule.yml | 5 | 40% | 0 | 3 |
| scorecard-watch.yml | 2 | 100% | 0 | 48 |
| scorecard.yml | 1 | 100% | 0 | 96 |
| tide-report.yml | 1 | 100% | 0 | 13 |
| ubuntu-esm.yml | 1 | 100% | 0 | 143 |

Automatic fixes this week: 0.

Importers switched off:

- `actions-archived`: unknown failure
- `go-2`: unknown failure
- `php-2`: unknown failure
- `rust-2`: unknown failure
<!-- pipeline-health:end -->
