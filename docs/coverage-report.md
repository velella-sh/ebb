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

Week of 2026-12-21 · Reference date 2026-12-24 UTC · [Signed data 2026.12.19](https://github.com/velella-sh/ebb/releases/tag/data-v2026.12.19)

**3064 rules · 2052 components · 26 recorded gaps**

Evidence comprises 3244 unique primary URLs. Archived evidence was recorded for 3112 of them. 3064 rules have a dated review at this reference date.

- runtime-line: 19
- text-successor: 0
- stale-rule: 0
- dead-source: 0
- requested-product: 0
- flagged-top-package: 7

Source lock SHA-256 `8cc61077c2dc1fec1c3fe537bb869d93566117e4db0ba0c819fbecbef096032a`. [Coverage inputs at this checkout](https://github.com/velella-sh/ebb/tree/190eb19fc1a8374dd485db8dd07127f6e98d4282/tools/coverage/expected).

## Ecosystems

| Ecosystem | Components | Rules | Events | Future dated | Confidence | Median review days (dated rules) | Source statuses | Archived URLs / primary URLs |
| --- | ---: | ---: | --- | ---: | --- | --- | --- | ---: |
| android | 2 | 7 | deprecated 3, end-of-support 2, scheduled-end-of-life 2 | 2 | tentative 7 | 18 (7) | ok 2 | 2 / 2 |
| ci-images | 3 | 5 | removed 4, scheduled-end-of-life 1 | 1 | confirmed 1, tentative 4 | 26 (5) | ok 3, unknown 2 | 5 / 5 |
| container | 29 | 94 | deprecated 2, end-of-active-support 3, end-of-extended-support 13, end-of-life 36, end-of-support 7, scheduled-end-of-life 33 | 48 | confirmed 25, tentative 69 | 19 (94) | ok 29, unknown 62 | 89 / 91 |
| cpp | 6 | 8 | deprecated 5, removed 3 | 0 | tentative 8 | 18 (8) | ok 8, unknown 4 | 9 / 12 |
| dart | 2 | 15 | deprecated 1, end-of-support 14 | 0 | tentative 15 | 17 (15) | ok 5, unknown 8 | 5 / 13 |
| database | 15 | 196 | deprecated 1, end-of-active-support 1, end-of-extended-support 19, end-of-life 37, end-of-support 56, scheduled-end-of-life 82 | 103 | confirmed 126, tentative 70 | 12 (196) | ok 17, unknown 16 | 33 / 33 |
| deno | 2 | 8 | end-of-life 4, end-of-support 3, scheduled-end-of-life 1 | 1 | tentative 8 | 19.5 (8) | ok 5, unknown 1 | 5 / 6 |
| distro | 40 | 119 | end-of-life 19, scheduled-end-of-life 100 | 100 | confirmed 119 | 8 (119) | unknown 104 | 104 / 104 |
| dotnet | 592 | 828 | deprecated 805, end-of-support 20, removed 1, scheduled-end-of-life 2 | 2 | confirmed 791, tentative 37 | 15 (828) | ok 6, unknown 1236 | 1241 / 1242 |
| elixir | 3 | 7 | deprecated 1, end-of-life 6 | 0 | tentative 7 | 18 (7) | ok 8, unknown 3 | 8 / 11 |
| github-actions | 106 | 120 | deprecated 2, end-of-life 48, end-of-support 45, removed 19, scheduled-end-of-life 6 | 6 | tentative 120 | 18 (120) | ok 27, unknown 184 | 146 / 211 |
| go | 196 | 209 | deprecated 202, end-of-support 6, removed 1 | 0 | confirmed 195, tentative 14 | 15 (209) | ok 8, unknown 206 | 213 / 214 |
| helm-charts | 40 | 40 | deprecated 40 | 0 | confirmed 2, tentative 38 | 19 (40) | unknown 56 | 43 / 56 |
| infrastructure | 7 | 22 | end-of-active-support 3, end-of-support 7, scheduled-end-of-life 12 | 12 | tentative 22 | 18 (22) | unknown 13 | 13 / 13 |
| java | 9 | 52 | deprecated 5, end-of-extended-support 15, end-of-life 1, end-of-support 9, removed 21, scheduled-end-of-life 1 | 4 | confirmed 2, tentative 50 | 18 (52) | ok 9, unknown 31 | 39 / 40 |
| kubernetes | 202 | 254 | end-of-extended-support 13, end-of-life 17, end-of-support 11, removed 204, scheduled-end-of-life 9 | 21 | confirmed 207, tentative 47 | 15 (254) | ok 15, unknown 165 | 180 / 180 |
| nodejs | 1 | 83 | deprecated 25, end-of-life 7, removed 47, scheduled-end-of-life 4 | 4 | confirmed 8, tentative 75 | 18 (83) | ok 6, unknown 4 | 10 / 10 |
| npm | 303 | 324 | deprecated 305, end-of-life 9, end-of-support 8, scheduled-end-of-life 2 | 2 | confirmed 238, tentative 86 | 15 (324) | ok 78, unknown 337 | 397 / 415 |
| osv | 2 | 2 | deprecated 2 | 0 | tentative 2 | 18 (2) | ok 4 | 4 / 4 |
| php | 252 | 270 | deprecated 250, end-of-active-support 5, end-of-life 7, end-of-support 2, scheduled-end-of-life 6 | 8 | confirmed 250, tentative 20 | 15 (270) | ok 13, unknown 275 | 277 / 288 |
| python | 91 | 187 | deprecated 67, end-of-active-support 2, end-of-life 60, end-of-support 1, removed 51, scheduled-end-of-life 6 | 6 | confirmed 47, tentative 140 | 18 (187) | ok 63, unknown 126 | 186 / 189 |
| ruby | 3 | 19 | end-of-active-support 2, end-of-life 14, removed 1, scheduled-end-of-life 2 | 2 | confirmed 12, tentative 7 | 12 (19) | ok 6, unknown 11 | 17 / 17 |
| rust | 9 | 11 | deprecated 8, end-of-support 3 | 0 | confirmed 4, tentative 7 | 18 (11) | ok 6, unknown 11 | 17 / 17 |
| scala | 2 | 9 | end-of-life 2, end-of-support 6, scheduled-end-of-life 1 | 1 | tentative 9 | 18 (9) | ok 4, unknown 9 | 13 / 13 |
| serverless | 127 | 138 | deprecated 5, end-of-life 71, end-of-support 42, scheduled-end-of-life 20 | 23 | confirmed 112, tentative 26 | 15 (138) | ok 10, unknown 19 | 28 / 29 |
| shell | 1 | 8 | end-of-life 7, scheduled-end-of-life 1 | 1 | tentative 8 | 18 (8) | ok 1, unknown 1 | 1 / 2 |
| swift | 3 | 6 | end-of-support 6 | 0 | tentative 6 | 18 (6) | ok 3, unknown 3 | 6 / 6 |
| terraform | 6 | 23 | deprecated 3, end-of-support 16, removed 4 | 0 | tentative 23 | 26 (23) | ok 13, unknown 26 | 39 / 39 |

## endoflife.date identifier overlap

Ebb maps **43 of 303** endoflife.date products with a published PURL. The response was recorded on 2026-12-22.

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
| generic | 8 |
| github | 238 |
| golang | 7 |
| hex | 1 |
| maven | 25 |
| npm | 18 |
| nuget | 1 |
| oci | 23 |
| pypi | 4 |
| rpm | 15 |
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
| dotnet | Two catalog pages with registration and download confirmation, plus packed acceptance package | 1919 | 23 | 1 | 1 (4.35%) |
| php | Complete Packagist abandonment list with official lifetime download totals | 49770 | 2879 | 248 | 248 (8.61%) |
| go | 3,000 ranked modules and two explicit requirement levels | 4166 | 313 | 200 | 194 (61.98%) |
| rust | Complete pinned RustSec advisory set with crates.io confirmation | 271 | 257 | 8 | 8 (3.11%) |

## Recorded weekly trend

| Week (UTC) | Data version | Rules | Components | Recorded gaps | Product requests |
| --- | --- | ---: | ---: | ---: | --- |
| 2026-11-23 | 2026.11.11 | 782 | 416 | 733 | Included |
| 2026-11-30 | 2026.11.11 | 782 | 416 | 754 | Included |
| 2026-12-14 | 2026.12.04 | 922 | 445 | 303 | Included |
| 2026-12-21 | 2026.12.19 | 3064 | 2052 | 26 | Included |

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
