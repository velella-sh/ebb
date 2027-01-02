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

Week ending 2027-01-02, built from the GitHub Actions runs API and importer output.

| Pipeline | Runs | Success | Reruns | Median seconds |
| --- | ---: | ---: | ---: | ---: |
| action-canary.yml | 2 | 100% | 0 | 181 |
| archive-sources.yml | 1 | 100% | 0 | 75 |
| autopilot.yml | 6 | 83.3% | 0 | 21 |
| ci.yml | 6 | 83.3% | 0 | 760 |
| contrib-merge.yml | 6 | 100% | 0 | 26 |
| coverage-report.yml | 1 | 100% | 0 | 145 |
| cutoff-record.yml | 1 | 0% | 0 | 2 |
| data-release.yml | 10 | 20% | 0 | 945 |
| declare-outreach.yml | 1 | 100% | 0 | 26 |
| deploy-site.yml | 6 | 50% | 0 | 428 |
| fuzz.yml | 1 | 100% | 0 | 55 |
| hackage-deprecations.yml | 1 | 0% | 0 | 51 |
| importers.yml | 14 | 28.6% | 3 | 12082 |
| lambda-consequences.yml | 1 | 100% | 0 | 55 |
| managed-database-depth.yml | 1 | 100% | 0 | 44 |
| managed-kubernetes.yml | 1 | 100% | 0 | 48 |
| mutation.yml | 1 | 0% | 0 | 407 |
| npm-ranked.yml | 2 | 50% | 0 | 5356 |
| pipeline-health.yml | 4 | 25% | 0 | 1224 |
| precision.yml | 11 | 100% | 0 | 262 |
| quickstart-time.yml | 2 | 0% | 1 | 1195 |
| quickstarts.yml | 5 | 80% | 0 | 70 |
| registry-crawl.yml | 1 | 0% | 0 | 3699 |
| release-prepare.yml | 1 | 0% | 0 | 62 |
| release-signatures.yml | 4 | 100% | 0 | 298 |
| release-verify.yml | 2 | 100% | 0 | 609 |
| renovate-e2e.yml | 1 | 100% | 0 | 104 |
| rhel-appstreams.yml | 1 | 100% | 0 | 51 |
| rust-macos.yml | 3 | 100% | 0 | 214 |
| schedule.yml | 9 | 22.2% | 0 | 951 |
| scorecard-watch.yml | 2 | 100% | 0 | 48 |
| scorecard.yml | 1 | 100% | 0 | 96 |
| serverless-lifecycle.yml | 1 | 100% | 0 | 42 |
| tide-report.yml | 1 | 100% | 0 | 13 |

Automatic fixes this week: 0.

Importers switched off:

- `actions-archived`: unknown failure
- `github-actions-runtime`: unknown failure
- `go-2`: unknown failure
- `php-2`: unknown failure
- `rust-2`: unknown failure
<!-- pipeline-health:end -->
