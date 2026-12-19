---
title: Data coverage report
description: Weekly coverage counts for the signed Ebb dataset, with evidence, archive and review status by ecosystem.
layout: doc
permalink: /coverage-report/
---

See the [coverage gaps](https://velella.sh/ebb/gaps/) for evidence-backed work and the [coverage card](https://velella.sh/ebb/assets/coverage-card.svg) for the same headline counts.

The [coverage inventories](https://velella.sh/ebb/coverage-inventories/) record primary evidence, support-policy gaps and proposed batches for the next review.

## Six registries checked from the installed package

On 2026-12-19 the [offline package test](https://github.com/velella-sh/ebb/blob/main/tests/thin-registries/tarball.test.ts) replayed 82 cases covering all 57 rules in these registries. The first count is from [v0.2.7](https://github.com/velella-sh/ebb/tree/v0.2.7/registry). The second is from the candidate tarball. The weekly signed snapshot below has its own publication date.

| Registry | Rules before → after | Distinct PURLs | Cases | Covered example and status on December 19 | Uncovered example |
| --- | ---: | ---: | ---: | --- | --- |
| Ruby | 19 → 20 | 4 | 27 | [Paperclip](https://github.com/thoughtbot/paperclip/blob/7b87df19e2766bca5ade1452ffd7b23d6b38301b/README.md) 6.1.0 · deprecated, no date | base64 0.2.0 |
| Swift | 6 → 6 | 3 | 10 | [iOS SDK](https://developer.apple.com/news/?id=9s0rgdy9) 17.5.0 · unsupported for submission since 2025-04-24 | apple/swift-numerics 1.0.0 |
| Scala | 9 → 9 | 2 | 13 | [Scala](https://www.scala-lang.org/development/) 3.8.0 · unsupported since 2026-09-03 | org.scala-lang/scala-library 2.13.12 |
| Android | 7 → 7 | 2 | 9 | [Play Billing](https://developer.android.com/google/play/billing/deprecation-faq) 9.0.0 · scheduled for 2028-08-31 | billing-ktx 7.0.0 |
| Elixir | 7 → 7 | 3 | 9 | [Elixir](https://github.com/elixir-lang/elixir/security/policy) 1.15.0 · end-of-life since 2026-06-03 | Hex phoenix 1.7.0 |
| C++ | 8 → 8 | 6 | 14 | [CMake policy compatibility](https://cmake.org/cmake/help/latest/release/3.31.html) 3.5.0 · deprecated since 2024-11-06 | FindZLIB in CMake 4.0.0 |

Each uncovered query returned `status: "ok"`, `coverage: "none"` and zero matches. Support remains unknown. The test checks the exact rule, date and source URL for each covered example. Historical rules can still have tentative evidence. The new Paperclip notice passed all ten required gates and the authority check. It applies to every version of the original gem. The maintained fork kt-paperclip is a separate package.

### Which packages to review next

The [December gap scan](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/unmatched-types.json) found 431 identities without an importer. Rank the [excluded packages](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/gap-excluded.jsonl) by distinct repositories, then sightings, then PURL. Ruby accounts for 398 identities and 631 sightings. Start with base64, benchmark and bigdecimal, each seen four times across three repositories. Swift accounts for 28 identities and 29 sightings. Start with swift-numerics, seen twice in one repository. The other five identities are unrelated generic components. For the four registries without a directly attributable gap sample, the table prioritizes smaller component inventories first. Shared Maven coordinates alone cannot establish Android or Scala ownership.

* **Ruby** — `ruby-1` reads branch status and end dates. A [yank](https://guides.rubygems.org/removing-a-published-gem/) concerns an individual release. Use maintainer notices for gem-wide deprecations. Reviewing the kt-paperclip gap identified the original gem's notice. It leaves the fork's gap open.
* **Swift** — `swift-1` reads Apple's Xcode submission floors. A SwiftPM dependency needs its own maintainer notice or declaration. SDK requirements say nothing about package retirement.
* **Scala** — Compare the maintainer's support guarantees with [stable releases](https://www.scala-lang.org/download/all.html). Check LTS separately. A Maven relocation describes artifact coordinates only.
* **Android** — Replay `android-1` against captured Google Play requirements for the applicable form factor. Billing uses its own major-version table. Keep the optional extension deadline separate.
* **Elixir** — Review the security window against stable releases. For Hex, check the exact release's [retirement reason and message](https://hex.hexdocs.pm/Mix.Tasks.Hex.Retire.html) before mapping an event.
* **C++** — `cpp-1` tracks CMake policy floors. Generator and module changes need explicit release notes. A policy warning cannot retire a C++ library.

The [importer manifest](https://github.com/velella-sh/ebb/blob/main/tools/importers/manifest.ts) and [validated declarations](https://github.com/velella-sh/ebb/blob/main/registry/declared.json) supply no additional eligible package batch for these six. The [declaration scan](https://github.com/velella-sh/ebb/blob/main/metrics/declared/baseline.json) found zero valid declarations among 10,585 reads. The [December 19 audit](https://github.com/velella-sh/ebb/blob/main/metrics/precision/2026-12-19.json) sampled one android-1 rule and could not verify it. The other three named importers have no sample. None has the four weekly samples required for a [precision floor](/accuracy/). No importer was activated. The [change budget](https://github.com/velella-sh/ebb/blob/main/tools/safety/budget.ts) allows one addition per registry at these sizes. Ruby used one manual addition.

## How top-package coverage is measured

Each monthly measurement checks the first 1,000 distinct normalized names in each ranking. npm uses a pinned [public npm download ranking](https://github.com/ConorsCode/open-dependency-risk/blob/main/data/README.md). The source ranks a candidate pool from npm search and a curated seed list using npm’s weekly download counts. The reported coverage describes that sample. PyPI uses the pinned [30-day download export](https://github.com/hugovk/top-pypi-packages) documented in the [coverage inventories](https://velella.sh/ebb/coverage-inventories/). Each ranking snapshot records its source revision, fetch time and SHA-256. The two ranking dates can differ from the flag-check date.

npm counts a package as flagged when its official `latest` manifest has a nonempty `deprecated` notice. PyPI counts projects marked `archived`, `deprecated` or `quarantined` by the official Simple API and uses the latest version exposed by PyPI for the range check. A flagged package is covered when an Ebb rule matches its PURL identity and version. A flagged project without an exposed release remains in the denominator without a demonstrated match. The report lists packages without a verified flag response separately. Download volume, release age and repository activity supply no lifecycle flags.

The coverage percentage is the covered count divided by the flagged count. It is unavailable when the sample has no flags. The snapshots and observations are recorded in [the metrics directory](https://github.com/velella-sh/ebb/tree/main/metrics/top-packages).

<!-- coverage:begin -->

Week of 2026-12-14 · Reference date 2026-12-17 UTC · [Signed data 2026.12.04](https://github.com/velella-sh/ebb/releases/tag/data-v2026.12.04)

**922 rules · 445 components · 303 recorded gaps**

Evidence comprises 608 unique primary URLs. Archived evidence was recorded for 464 of them. 922 rules have a dated review at this reference date.

- runtime-line: 66
- text-successor: 226
- stale-rule: 4
- dead-source: 0
- requested-product: 0
- flagged-top-package: 7

Source lock SHA-256 `a196a7d7dd7734b931e49a8933d95467ef93c4cb030a295af5c946139de657ae`. [Coverage inputs at this checkout](https://github.com/velella-sh/ebb/tree/d83a08f440bfff6b6ec3215fa33e03fb001d4925/tools/coverage/expected).

## Ecosystems

| Ecosystem | Components | Rules | Events | Future dated | Confidence | Median review days (dated rules) | Source statuses | Archived URLs / primary URLs |
| --- | ---: | ---: | --- | ---: | --- | --- | --- | ---: |
| android | 2 | 6 | deprecated 3, end-of-support 1, scheduled-end-of-life 2 | 2 | tentative 6 | 19 (6) | ok 2 | 2 / 2 |
| ci-images | 3 | 5 | removed 3, scheduled-end-of-life 2 | 1 | tentative 5 | 19 (5) | ok 3 | 3 / 3 |
| container | 27 | 57 | deprecated 2, end-of-active-support 2, end-of-extended-support 13, end-of-life 27, end-of-support 1, scheduled-end-of-life 12 | 25 | tentative 57 | 19 (57) | ok 31, unknown 32 | 34 / 63 |
| cpp | 4 | 5 | deprecated 3, removed 2 | 0 | tentative 5 | 59 (5) | ok 8 | 8 / 8 |
| dart | 2 | 15 | deprecated 1, end-of-support 14 | 0 | tentative 15 | 19 (15) | ok 5 | 5 / 5 |
| database | 13 | 51 | end-of-extended-support 1, end-of-life 26, end-of-support 19, scheduled-end-of-life 5 | 6 | tentative 51 | 19 (51) | ok 17, unknown 7 | 24 / 24 |
| deno | 2 | 8 | end-of-life 4, end-of-support 3, scheduled-end-of-life 1 | 1 | tentative 8 | 19 (8) | ok 5, unknown 1 | 5 / 6 |
| dotnet | 7 | 23 | deprecated 5, end-of-support 15, removed 1, scheduled-end-of-life 2 | 2 | tentative 23 | 19 (23) | ok 8, unknown 7 | 8 / 15 |
| elixir | 3 | 5 | deprecated 1, end-of-life 4 | 0 | tentative 5 | 19 (5) | ok 8 | 8 / 8 |
| github-actions | 40 | 54 | deprecated 2, end-of-support 45, removed 7 | 0 | tentative 54 | 32 (54) | ok 27, unknown 62 | 27 / 89 |
| go | 7 | 14 | deprecated 7, end-of-support 6, removed 1 | 0 | tentative 14 | 19 (14) | ok 8, unknown 2 | 8 / 10 |
| infrastructure | 7 | 22 | end-of-active-support 3, end-of-support 7, scheduled-end-of-life 12 | 12 | likely 22 | 19 (22) | unknown 11 | 0 / 11 |
| java | 6 | 30 | deprecated 3, end-of-extended-support 15, end-of-life 1, end-of-support 9, removed 1, scheduled-end-of-life 1 | 4 | tentative 30 | 20 (30) | ok 9, unknown 3 | 9 / 12 |
| kubernetes | 48 | 80 | end-of-life 16, end-of-support 8, removed 50, scheduled-end-of-life 6 | 4 | tentative 80 | 19 (80) | ok 15 | 15 / 15 |
| nodejs | 1 | 83 | deprecated 25, end-of-life 7, removed 47, scheduled-end-of-life 4 | 4 | tentative 83 | 57 (83) | ok 4 | 4 / 4 |
| npm | 81 | 90 | deprecated 71, end-of-life 9, end-of-support 7, scheduled-end-of-life 3 | 2 | tentative 90 | 61 (90) | ok 89, unknown 82 | 157 / 171 |
| osv | 2 | 2 | deprecated 2 | 0 | tentative 2 | 51 (2) | ok 4 | 4 / 4 |
| php | 7 | 25 | deprecated 5, end-of-active-support 5, end-of-life 7, end-of-support 2, scheduled-end-of-life 6 | 8 | tentative 25 | 19 (25) | ok 17, unknown 1 | 17 / 18 |
| python | 42 | 138 | deprecated 40, end-of-active-support 2, end-of-life 38, end-of-support 1, removed 51, scheduled-end-of-life 6 | 6 | tentative 138 | 57 (138) | ok 64, unknown 26 | 81 / 90 |
| ruby | 3 | 19 | end-of-active-support 2, end-of-life 14, removed 1, scheduled-end-of-life 2 | 2 | tentative 19 | 19 (19) | ok 6 | 6 / 6 |
| rust | 5 | 6 | deprecated 4, end-of-support 2 | 0 | tentative 6 | 61 (6) | ok 6 | 6 / 6 |
| scala | 2 | 3 | end-of-life 2, end-of-support 1 | 0 | tentative 3 | 19 (3) | ok 5 | 5 / 5 |
| serverless | 127 | 138 | deprecated 3, end-of-life 71, end-of-support 41, scheduled-end-of-life 23 | 23 | tentative 138 | 19 (138) | ok 10, unknown 4 | 10 / 14 |
| shell | 1 | 7 | end-of-life 7 | 0 | likely 2, tentative 5 | 19 (7) | ok 1 | 1 / 1 |
| swift | 2 | 3 | end-of-support 3 | 0 | tentative 3 | 19 (3) | ok 3 | 3 / 3 |
| terraform | 4 | 33 | deprecated 1, end-of-life 7, end-of-support 24, removed 1 | 0 | likely 10, tentative 23 | 19 (33) | ok 17, unknown 15 | 31 / 32 |

## endoflife.date identifier overlap

Ebb maps **34 of 211** endoflife.date products with a published PURL. The response was recorded on 2026-12-16.

Products without a published PURL cannot be mapped. An unmapped product appears once under each PURL type it publishes.

| PURL type | Unmapped products |
| --- | ---: |
| alpm | 1 |
| apk | 10 |
| brew | 10 |
| chocolatey | 5 |
| composer | 17 |
| deb | 14 |
| docker | 63 |
| gem | 1 |
| generic | 8 |
| github | 127 |
| golang | 8 |
| hex | 1 |
| maven | 27 |
| npm | 23 |
| nuget | 4 |
| oci | 23 |
| pypi | 4 |
| rpm | 16 |
| scoop | 2 |
| swid | 1 |
| winget | 4 |

## Coverage of flagged top packages

Package flags were checked on 2026-12-05 UTC against checkout `471bdaf2737e31907d6f3a817402068b3f13e7b2` (site data pin 2026.12.04).

- npm: 4 of 8 flagged packages covered (50.0%). Sample: 1000 packages, 0 unavailable or without a reported status. Ranking snapshot 2026-12-05, SHA-256 `5eb065b43fffd68cc689ee13ea8e53b789d2190bb671afddaa6e141345b3bb5c`.
- PyPI: 0 of 3 flagged packages covered (0.0%). Sample: 1000 packages, 0 unavailable or without a reported status. Ranking snapshot 2026-12-01, SHA-256 `d502e930718526669932733ad284d921e2bcd6b315148c810382a9d20113c9e0`.

## Registry deprecation coverage

Candidate observations from 2026-12-09. Coverage is calculated for the observed cohort of each registry.

| Registry | Observation scope | Packages checked | Candidates | Rules | Candidates covered |
| --- | --- | ---: | ---: | ---: | ---: |
| dotnet | Two catalog pages with registration and download confirmation, plus packed acceptance package | 1919 | 23 | 0 | 0 (0%) |
| php | Complete Packagist abandonment list with official lifetime download totals | 49770 | 2879 | 5 | 5 (0.17%) |
| go | 3,000 ranked modules and two explicit requirement levels | 4166 | 313 | 6 | 6 (1.92%) |
| rust | Complete pinned RustSec advisory set with crates.io confirmation | 271 | 257 | 4 | 4 (1.56%) |

## Recorded weekly trend

| Week (UTC) | Data version | Rules | Components | Recorded gaps | Product requests |
| --- | --- | ---: | ---: | ---: | --- |
| 2026-11-23 | 2026.11.11 | 782 | 416 | 733 | Included |
| 2026-11-30 | 2026.11.11 | 782 | 416 | 754 | Included |
| 2026-12-14 | 2026.12.04 | 922 | 445 | 303 | Included |

<!-- coverage:end -->

## What the report counts

| Measure | Denominator and source |
| --- | --- |
| Components | Distinct Package URL identities in the signed snapshot, ignoring versions and normalizing with Ebb's matcher. The global count deduplicates identities across ecosystems. |
| Rules and events | Signed rule rows. Each rule contributes to one ecosystem and one event. |
| Future-dated rules | Signed rules whose recorded deadline is later than the reference day. A month-precision rule uses the stored end-of-month date for this total. |
| Confidence | Signed rule confidence or Ebb's existing evidence and precision calculation when the field is absent. |
| Median review age | Whole UTC days since each rule's reviewed date. The reported denominator includes only recorded reviews no later than the reference day. A median of two middle values can end in half a day. |
| Source status | Distinct primary evidence URLs within the scope, joined to the checked-in source lock at the build commit. Observations dated later than the reference date and locations without a dated entry are unknown. A URL can occur in several ecosystems. |
| Archive coverage | Unique primary URLs with a recorded archive beside the signed rule or in an eligible source-lock entry, divided by unique primary URLs. This measures recorded archive coverage. |

The signed release provides the rules and review windows. The source lock and [expected runtime inventories](https://github.com/velella-sh/ebb/tree/main/tools/coverage/expected) are separate, revisioned inputs. A build uses an explicit UTC reference date for deadlines, review ages and evidence observations. The report reads local files without network access. Its workflow retrieves the signed artifacts and any available GitHub inputs before invoking it.

## What counts as a gap

- **Runtime release line** uses the official schedules and reviewed [expected inventory](https://velella.sh/ebb/coverage/), and the existing rule-range check. A runtime with no dated schedule has a documented limit.
- **Text-only successor** means a signed rule has non-empty text in `replacement` and no structured entries in `replacements`. The audit's classifications are suggestions for review.
- **Stale rule** has exceeded the signed registry's review window. The registry default is 365 days.
- **Dead source** is a unique primary URL with an eligible source-lock status of unreachable or archive-only. Missing observations remain unknown.
- **Requested product** is an open GitHub `new-product` issue whose canonical PURL is absent from the signed snapshot. Requests with an indeterminate PURL are counted separately when the issue queue can be read.

The recorded gap total sums these categories. One component can appear in multiple categories. Archived history uses a UTC Monday week key and keeps the first captured entry for each week. The [weekly workflow](https://github.com/velella-sh/ebb/actions/workflows/coverage-report.yml) runs on Thursdays, using the data version pinned by Pages. It archives the report, gap list and SVG and opens or updates a pull request from `automation/weekly-coverage` with the generated pages, card and weekly history. Run the workflow on `main` with the reference date left blank to refresh the pull request manually. A dispatch with an explicit date creates a preview. Pages carries forward the archived history during its regular deploys.
