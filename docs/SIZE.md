---
title: Bundle Size and Limits
description: Bundle size budgets and zero-dependency footprint of Ebb.
layout: doc
permalink: /size/
---

# Package Size and Budget

The npm package has no runtime dependencies. Its byte limits grow with the number and kind of rules. The packed limit is 550,000 bytes plus 360 bytes per registry-flag rule and 480 bytes per vendor-page rule, capped at 32 MiB. The unpacked limit is 2,200,000 bytes plus 4,700 and 5,500 bytes per rule respectively. The [December 2026 projection](https://github.com/velella-sh/ebb/blob/main/metrics/size/projection-2026-12.json) measured about 3,021 and 3,517 JSON bytes per rule, before the verdict index and release overhead. Its 100,000-rule full-format scenario used about 26 MiB packed, leaving room below the hard limit while bounding consumer download size.

The largest registry-flag rule measured 94,376 bytes and the largest vendor-page rule measured 6,674 bytes. Individual rule limits are 100,000 and 8,000 bytes respectively. CI applies both the per-rule limits and the staged npm package limits.

Consumers can import `@velella/ebb/data/ecosystems/<ecosystem>` to bundle a single ecosystem. See the [dated performance measurements](/benchmarks/) for application bundle sizes and timings.

## How Size Is Measured

:::terminal
$ npm run size
:::

The command measures the same staged package prepared for release by `npm run pack:release`. It reports packed bytes, unpacked bytes, file count, unpacked bytes by group, and the ten largest files. It also checks the existing static API and site data budgets. GitHub Actions runs the command on every pull request. Release staging compacts compiled JavaScript in the npm tarball. The regular build stays readable.

The [package diet decision](https://github.com/velella-sh/ebb/blob/main/records/decisions/package-diet-budget.md) records the baseline and savings. Earlier decisions cover [infrastructure](https://github.com/velella-sh/ebb/blob/main/records/decisions/infrastructure-size-budget.md), [compatibility](https://github.com/velella-sh/ebb/blob/main/records/decisions/compatibility-size-budget.md), [conformance](https://github.com/velella-sh/ebb/blob/main/records/decisions/conformance-size-budget.md), [PURL aliases](https://github.com/velella-sh/ebb/blob/main/records/decisions/purl-alias-size-budget.md), [successors](https://github.com/velella-sh/ebb/blob/main/records/decisions/successor-data-budget.md), and the [lifecycle badge](https://github.com/velella-sh/ebb/blob/main/records/decisions/lifecycle-badge-size-budget.md).

The published [`@velella/ebb@0.2.2` tarball](https://registry.npmjs.org/@velella/ebb/-/ebb-0.2.2.tgz) measured 781,977 packed bytes, 8,873,195 unpacked bytes, and 404 files. The unpacked size and file count match the [npm registry metadata](https://registry.npmjs.org/@velella%2febb/0.2.2). These are historical measurements for the tagged release.

The published [`@velella/ebb@0.3.0` tarball](https://registry.npmjs.org/@velella/ebb/-/ebb-0.3.0.tgz) measured 1,467,020 packed bytes, 14,989,808 unpacked bytes, and 615 files. It fits that release's scaled budgets of 2,493,520 packed and 25,426,300 unpacked bytes. These are historical measurements for the tagged release.

## Registry format in 0.2.5

Starting in 0.2.5, the ecosystem documents under `registry/*.json` in the npm package use a compact representation. For the full registry shape, import `data` or `rules` from `@velella/ebb/data/ecosystems/<ecosystem>`. The package root continues to return the same results. The repository registry files, static API, and signed data releases keep the full format.

`npm run size` measured the same staged package with the full and the compact format, using the registry that stores canonical PURLs:

| Registry format | Packed bytes | Unpacked bytes | Files |
| --- | ---: | ---: | ---: |
| Full | 1,085,585 | 11,932,318 | 475 |
| Compact | 1,119,960 | 10,146,420 | 475 |

The compact format removes 1,785,898 unpacked bytes (15.0%). The packed tarball grows by 34,375 bytes (3.2%) because the staged compression sees less repetition in the compact text. Both figures stay inside the package budgets above.

## Package Contents

| Path | Consumer or use |
| --- | --- |
| `ATTRIBUTION.md` | Attribution for the shipped data. |
| `LICENSE` | MIT terms for the library and tooling. |
| `LICENSE-DATA` | CC BY 4.0 terms for the lifecycle data. |
| `README.md` | npm package documentation and quickstart. |
| `conformance/` | Released consumer vectors and adapter for the `ebb conformance` command. |
| `data/` | Sigstore trust root used for offline bundle signature verification and its attribution. |
| `dist/` | Compiled library exports and types, CLI, MCP server, offline declaration validator, and rule route lookup. |
| `lifecycle.json` | The package’s own machine-readable lifecycle declaration, referenced in `package.json`. |
| `llms-full.txt` | Expanded Ebb reference for offline agent tools. |
| `llms.txt` | Compact Ebb reference and links for agent tools. |
| `package.json` | npm package identity, exports, binary, and configuration. |
| `registry/` | Offline ecosystem rules and tables read by the library, public registry subpaths, and browser-compatible data modules. |
| `schemas/` | JSON schemas for the distributed data formats and consumer artifacts. |
| `server.json` | Published MCP server package metadata. |
| `skills/` | The documented Ebb agent skill and its manifests. |

The eval-task, source-heal, and source-report schemas serve repository tooling. Their source and tests remain in the repository. The `./*` export maps the compiled JavaScript tree, including the conformance modules, so removing its modules would break subpaths.

## Raising a Budget

Document why the increase is needed and the measured change. Update the affected allowance in `ebb.npmSize` (or `ebb.sizeBudget` for the hard cap), then run `npm run size`. The report lists extracted bytes per registry file, including its verdict index. The release workflow checks the exact candidate tarball and confirms that npm serves those same bytes. It publishes the scale benchmark report with the release.

The Kubernetes gate and Helm chart preview measured 4,665,768 unpacked npm bytes, 63,042 gzip API index bytes, and 8,910,823 site data bytes. The follow-up Helm import measured 4,815,268 unpacked bytes and 66,547 gzip API index bytes. The adjusted limits are 4,850,000 unpacked bytes, 66 KiB for the gzip API index, and 9 MiB for site data.

The candidate with the full Helm import and 194 additional Go rules measured 565,629 packed bytes and 5,190,796 unpacked bytes. The gzipped API index and combined API data reached 80,376 and 273,000 bytes. The API limits for these two files are 84 KiB and 275 KiB.

The full NuGet cohort ships 793 additional deprecation ranges in the offline registry. The measured candidate contained 672,727 packed npm bytes and 7,170,227 unpacked bytes. Its gzip API index and all-rules response measured 126,811 and 369,051 bytes. Generated site data measured 13,285,359 bytes. The adjusted limits reserve 690,000 packed bytes, 7,300,000 unpacked bytes, 128 KiB for the gzip API index, 40 KiB for the gzip search index, 368 KiB for the gzip all-rules response, and 13 MiB for site data.

The Packagist abandoned-package cohort ships 226 additional offline rules. The measured candidate contained 701,130 packed npm bytes and 7,713,943 unpacked bytes. Its gzip API index and all-rules response measured 147,248 and 402,946 bytes. Generated site data measured 14,691,630 bytes. The adjusted limits reserve 715,000 packed bytes, 7,800,000 unpacked bytes, 152 KiB for the gzip API index, 44 KiB for the gzip search index, 400 KiB for the gzip all-rules response, and 15 MiB for site data.

The runtime coverage cohort (Debian, MariaDB, MongoDB, PostgreSQL, Redis, RHEL and SLES lifecycle rules) raised the gzip all-rules response to 413,111 bytes. The limit for that response is now 417,300 bytes (about 1% headroom, `ebb.staticApiBudgets.allGzip`).

The Wayback archive backfill adds about 900 `archiveUrl` and `archivedAt` fields to the shipped registry. The measured tarball is 717,546 packed bytes and 7,880,053 unpacked bytes. The limits are now 720,000 packed bytes and 7,900,000 unpacked bytes. The gzip all-rules response stays within its limit because `all.json` is written without indentation.

The five reviewed Terraform provider deprecation and removal rules add 719,974 packed bytes and 7,906,496 unpacked bytes. The adjusted limits reserve 725,000 packed bytes and 7,920,000 unpacked bytes.

The 48 archived GitHub Actions and 18 runner retirement rules brought the measured tarball to 735,531 packed bytes and 8,237,450 unpacked bytes. The limits for that cohort were 750,000 packed bytes, 8,500,000 unpacked bytes, `ebb.staticApiBudgets.searchGzip` 46,080 bytes, and `ebb.siteDataBudget` 16,777,216 bytes.

The gaps-to-rules and npm-deprecated-top rule cohorts (#1824, #1825) raised the gzip all-rules response to 447,010 bytes when measured from freshly generated site data. The limit for that response is now 452,000 bytes (about 1% headroom, `ebb.staticApiBudgets.allGzip`). The npm-deprecated-top cohort raised the package limits to 800,000 packed bytes and 9,000,000 unpacked bytes.

Replaying the evidence for 759 existing rules in #1862 brought the gzip all-rules response to 530,742 bytes. The response includes the dated review trails, archive references and exact version sets. Its budget increases from 495,000 to 535,000 bytes.

Reverifying another 178 backlog rules in #1862 increased the gzip all-rules response to 538,660 bytes and the gzipped Worker bundle to 524,297 bytes. The respective budgets are 545,000 bytes and 516 KiB to accommodate the additional source references and review trails. The December reverification refresh raised the gzipped Worker bundle to 528,405 bytes, so its budget is now 520 KiB. The deb, rpm and apk version schemes raised it to 521 KiB. The canonical identity review trails raise it to 523 KiB.

The RHEL package cohort adds exact RPM build lists, source references, and review trails. With that cohort, the gzip all-rules response measured 550,916 bytes and the gzipped Worker bundle measured 538,312 bytes. Their limits are 554,000 bytes and 528 KiB, respectively.

The Alpine package cohort raised those measurements to 557,185 bytes and 545,135 bytes. The corresponding limits are 560,500 bytes and 536 KiB.

With the Debian package cohort, the gzip all-rules response and gzipped Worker bundle have limits of 565,500 bytes and 542 KiB, respectively.

The JVM coverage adds 56 product rules and 12 image rules. The gzipped all-rules response measured 571,847 bytes, and generated site data measured 23,132,738 bytes. The affected limits are 578,000 bytes for the response and 23,400,000 bytes for site data. The gzipped Worker bundle measured 559,150 bytes, so its limit is 548 KiB.

The combined JVM and operating-system coverage measured 578,292 gzip bytes for the all-rules response, 23,486,635 bytes of site data, and 565,399 gzip bytes for the Worker bundle. The limits are 585,000 bytes for the response, 23,700,000 bytes for site data, and 557 KiB for the Worker.

The framework family rollout grows the dataset by 184 lifecycle entries. With the JVM and operating-system cohorts, the Worker built from the installed package measures 594,175 gzip bytes against a 600 KiB budget. Site data measures 24,793,396 bytes against a 25,000,000-byte budget. The static API budgets are 210 KiB for the gzipped index, 58 KiB for the gzipped search index, and 603,000 bytes for the gzipped all-rules response. The isolated npm data bundle measures 1,010,652 bytes, with a 1,025,000-byte budget.

The 96 managed service rules bring generated site data to 25,311,433 bytes. The site data limit is 25,600,000 bytes.

The model lifecycle registry adds 745 lifecycle entries, including 493 regional Bedrock entries. With the managed service coverage, generated site data measured 30,603,890 bytes. The gzipped API index, search index and all-rules response measured 252,554, 68,859 and 633,379 bytes. Their limits are 31,500,000 bytes for site data, 256 KiB for the gzipped index, 72 KiB for the gzipped search index and 647,000 bytes for the gzipped all-rules response. The gzipped Worker measured 614,014 bytes against a 610 KiB budget.

With the server, database, managed-cloud, API model, and developer-tool coverage, generated site data measures 31,534,619 bytes against a 31,700,000-byte budget. The freshly generated gzipped all-rules response measures 651,177 bytes against a 655,000-byte budget. The combined Worker measures 630,252 gzip bytes against a 620 KiB budget.

The cloud SDK and platform sunset cohort adds 13 lifecycle entries for the AWS SDK majors, Azure Service Bus, Google Gemini libraries, GitHub REST and Ad Manager SOAP versions. The freshly generated gzipped all-rules response measures 655,776 bytes, so `ebb.staticApiBudgets.allGzip` rises from 655,000 to 663,000 bytes (about 1% headroom). The combined Worker measures 636,177 gzip bytes, so its budget rises from 620 KiB to 630 KiB.

The PyPI yanked-release cohort adds 9 lifecycle entries for files withdrawn from the Simple API, with archived raw responses and review trails. Generated site data measures 31,728,374 bytes, so `ebb.siteDataBudget` rises from 31,700,000 to 31,900,000 bytes.

The Cargo yanked-version cohort adds 5 lifecycle entries for versions withdrawn from the crates.io sparse index, with archived index responses and review trails; three yanked tempfile versions stay unresolved because an existing successor rule recommends tempfile. Generated site data measures 31,763,334 bytes, within the existing 31,900,000-byte budget. The combined Worker measures 646,366 gzip bytes, so its budget rises from 630 KiB to 632 KiB.

The Ubuntu ESM tier cohort adds component-scoped support context claims for `nginx`, `pcre3` and `redis`, each with exact build lists. The combined Worker measures 647,861 gzip bytes, so its budget rises from 632 KiB to 634 KiB.

The Alpine branch cohort adds support context claims for `nginx`, `postgresql17` and `redis` per branch, repository and architecture.

The Debian support depth cohort adds 49 suite-scoped security support claims with exact binary build lists and archived exception references.

The RHEL Application Streams cohort adds 13 scoped distribution claims for RHEL 8, 9 and 10 streams to `registry/distro.json`; two cohort records stay unresolved with reasons. Generated site data measures 31,748,971 bytes against the existing 31,900,000-byte budget. The gzipped all-rules response measures 662,763 bytes against the existing 663,000-byte budget.

With the Alpine, Debian support depth and RHEL Application Streams cohorts, the combined Worker measures 653,304 gzip bytes, so its budget rises from 634 KiB to 640 KiB.

The Hackage cohort adds 12 package deprecation rules in a new `haskell` registry. The gzipped all-rules response measures 663,928 bytes, so `ebb.staticApiBudgets.allGzip` rises from 663,000 to 671,000 bytes (about 1% headroom). The combined Worker measures 659,768 gzip bytes, so its budget rises from 644 KiB to 649 KiB.

The Hex retirement cohort adds support context claims for 15 retired releases to `registry/elixir.json`. With the serverless lifecycle and Hackage cohorts merged, the combined Worker measures 660,580 gzip bytes, within the 649 KiB budget.

The managed Kubernetes cohort adds support context claims for GKE release channels, EKS support stages and AKS support plans. With it merged, the combined Worker measures 663,394 gzip bytes, within the 649 KiB budget.

The managed PostgreSQL depth cohort adds 24 Amazon RDS minor rules and conditional milestones on the managed PostgreSQL rules. The freshly generated gzipped all-rules response measures 666,613 bytes, so `ebb.staticApiBudgets.allGzip` rises from 663,000 to 673,000 bytes (about 1% headroom). With the Debian support depth, RHEL Application Streams and serverless lifecycle cohorts, the combined Worker measures 662,925 gzip bytes, so its budget rises from 640 KiB to 649 KiB.

With both the Hackage and managed PostgreSQL depth cohorts, generated site data measures 31,946,852 bytes, so `ebb.siteDataBudget` rises from 31,900,000 to 32,200,000 bytes, and the gzipped all-rules response measures 667,334 bytes against the 673,000-byte budget.

With the Hex retirement and managed PostgreSQL depth cohorts merged, the combined Worker measures 664,844 gzip bytes, so its budget rises from 649 KiB to 652 KiB.

The PostgreSQL 14 milestones and sources on the Azure and Cloud SQL rules bring the combined Worker to 668,240 gzip bytes, so its budget rises from 652 KiB to 655 KiB.

The web API removal rules add 18 per-browser symbols. The gzipped static `index.json` measures 262,696 bytes, so its budget rises from 256 KiB to 260 KiB, and the combined Worker measures about 671,700 gzip bytes, so its budget rises from 655 KiB to 657 KiB.

Migration guidance for the 50 most used rules adds constraints, steps and verification commands. The gzipped all-rules response measures 679,938 bytes, so `ebb.staticApiBudgets.allGzip` rises from 673,000 to 683,000 bytes, generated site data measures 32,201,440 bytes, so `ebb.siteDataBudget` rises from 32,200,000 to 32,400,000 bytes, and the combined Worker measures 676,998 gzip bytes, so its budget rises from 657 KiB to 664 KiB.

The JVM and .NET release-line cohort adds 108 lifecycle entries for Spring Framework, Quarkus, Tomcat and EF Core. Generated site data measures 32,711,965 bytes, so `ebb.siteDataBudget` rises from 32,400,000 to 32,900,000 bytes, and the combined Worker measures 683,454 gzip bytes, so its budget rises from 664 KiB to 670 KiB. The gzipped all-rules response measures 687,661 bytes, so `ebb.staticApiBudgets.allGzip` rises from 683,000 to 694,000 bytes.
The Electron and React Native release lines add 50 lifecycle rules. The gzipped all-rules response measures 685,249 bytes, so `ebb.staticApiBudgets.allGzip` rises from 683,000 to 692,000 bytes, generated site data measures 32,451,659 bytes, so `ebb.siteDataBudget` rises from 32,400,000 to 32,700,000 bytes, the combined Worker measures 681,909 gzip bytes, so its budget rises from 664 KiB to 680 KiB, and the isolated npm data bundle measures 1,130,887 bytes, so its budget rises from 1,025,000 to 1,160,000 bytes.

The Rails, Laravel, Symfony, Drupal and PHPUnit release lines add their vendor-backed entries. The gzipped all-rules response measures 689,517 bytes, so `ebb.staticApiBudgets.allGzip` rises from 692,000 to 694,000 bytes, and generated site data measures 32,765,512 bytes, so `ebb.siteDataBudget` rises from 32,700,000 to 33,000,000 bytes.

The NumPy, pandas, Ansible, Wagtail and Celery release-line rollout adds its rules and their review trails. Combined with the lines above, generated site data measures 32,853,748 bytes, so `ebb.siteDataBudget` rises from 32,700,000 to 33,000,000 bytes.

Merging both rollouts, the gzipped all-rules response measures 699,439 bytes, so `ebb.staticApiBudgets.allGzip` rises from 694,000 to 704,000 bytes, and generated site data measures 33,167,601 bytes, so `ebb.siteDataBudget` rises from 33,000,000 to 33,300,000 bytes.

With the JVM and .NET cohort merged on top of the JavaScript, Python and framework cohorts, generated site data measures 33,667,351 bytes, so `ebb.siteDataBudget` rises from 33,300,000 to 34,000,000 bytes, the gzipped all-rules response measures 706,186 bytes, so `ebb.staticApiBudgets.allGzip` rises from 704,000 to 713,000 bytes, and the combined Worker measures 698,766 gzip bytes, so its budget rises from 680 KiB to 690 KiB.

The 47 removed Node.js, Python and Java API rules raise the combined Worker to 708,132 gzip bytes, so its budget rises from 690 KiB to 712,000 bytes, and `ebb.staticApiBudgets.allGzip` rises from 713,000 to 720,000 bytes.

The confirmed GitHub Actions rules, their evidence trails and 15 new Action rules raise the combined Worker to 715,068 gzip bytes, so its budget rises from 712,000 to 720,000 bytes.
The same rules take the gzipped all-rules response to 727,370 bytes, so `ebb.staticApiBudgets.allGzip` rises from 720,000 to 730,000 bytes, and generated site data to 34,092,918 bytes, so `ebb.siteDataBudget` rises from 34,000,000 to 34,300,000 bytes.

The ESLint 9 support-policy rule takes generated site data to 34,300,034 bytes, so `ebb.siteDataBudget` rises from 34,300,000 to 34,400,000 bytes.

The 12 Java removals of JDK 9 to 17, merged with the Hibernate lines, take the gzipped all-rules response to 730,314 bytes, so `ebb.staticApiBudgets.allGzip` rises from 730,000 to 732,000 bytes.

The seven NixOS and Adobe Commerce rules take the gzipped all-rules response to 732,581 bytes, so `ebb.staticApiBudgets.allGzip` rises from 732,000 to 735,000 bytes, and the combined Worker to 721,038 gzip bytes, so its budget rises from 720,000 to 724,000 bytes.
