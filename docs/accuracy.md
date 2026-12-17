---
layout: doc
title: Lifecycle date benchmark
permalink: /accuracy/
---

# Lifecycle date benchmark

This benchmark compares Ebb and endoflife.date by product, release cycle, and date field. The [method mapping](https://github.com/velella-sh/ebb/blob/main/tools/accuracy/mapping.json) chooses the Ebb identity, lifecycle events, and vendor policy for each product. It pins an exact `coreutils` build from Alpine's main repository and an exact Debian or RHEL `tar` build for each tested release. It records why a phase is excluded when the meanings cannot be aligned with confidence.

The API's `eolFrom`, `eoasFrom`, and `eoesFrom` fields correspond to the benchmark's `eol`, `support`, and `extendedSupport` fields. The comparison uses the matching Ebb rules' deadlines and keeps their IDs and source links. For a rule covering several lines, only an explicit line deadline counts for an individual line. If Ebb returns conflicting dates, the row is not comparable. An absent date is missing evidence, and a row with no dates on either side is not comparable.

Agreement means the same day. When at least one source provides a month or year, agreement at coarser precision compares only the documented common precision. The agreement-rate denominator counts rows with usable dates on both sides and an aligned definition. Rows with missing or non-comparable data are counted separately and excluded from both rates.

An endoflife.date value never becomes evidence for an Ebb rule. Each disagreement is reviewed using the vendor's statement. The raw report preserves both values and identifies the Ebb rules and sources behind its date.

## Weekly data safety

The safety summary covers automatic registry changes during the previous seven days and the current importer switches. The [JSON summary](https://velella.sh/ebb/accuracy/safety.json) accompanies this page.

<!-- safety-results:start -->

- Week ending: 2026-12-08
- Auto-merged rules: 0
- Rollbacks: 0
- Quarantines: 0
- Importers switched off: 0
- Baseline agreements: 120
- Baseline disagreements: 18
- Current agreements: 120
- Current disagreements: 18

<!-- safety-results:end -->

The initial merge gate replays the December snapshot against the registry after the machine-gates rollout. Seven formerly missing dates became disagreements. The earlier comparison and its triage remain below.

## Recorded results

<!-- accuracy-results:start -->

Ebb bundled data 2026.12.16 · endoflife.date fetched 2026-12-16T19:31:08.032Z

- Compared **154** of **2226** rows across **45** mapped products.
- Exact-day agreement was **85.7%** (132/154).
- Agreement including coarser dates was **89.0%** (137/154).
- [Download the raw benchmark JSON](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/2026-12-16.json).

- Reproduce this report with `node dist/tools/accuracy/compare.js metrics/accuracy/endoflife-2026-12-16.json metrics/accuracy/2026-12-16.json --recorded` and `node dist/tools/accuracy/page.js metrics/accuracy/2026-12-16.json`.

### Outcomes

| Outcome | Rows |
| --- | ---: |
| Agree | 132 |
| Agree at coarser precision | 5 |
| Differ | 17 |
| Missing in Ebb | 245 |
| Missing in endoflife.date | 23 |
| Not comparable | 1804 |

### Results by product

#### alpine-linux

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 5 | 0 | 0 | 0 | 0 | 28 |
| support | 0 | 0 | 0 | 0 | 0 | 33 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 33 |

#### amazon-cdk

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 1 |
| support | 0 | 0 | 0 | 0 | 0 | 1 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 1 |

#### angular

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 14 | 0 | 0 |
| support | 0 | 0 | 0 | 14 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 14 |

#### apache-couchdb

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 11 |
| support | 0 | 0 | 0 | 0 | 0 | 11 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### bootstrap

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 4 |

#### bun

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 1 |
| support | 0 | 0 | 0 | 0 | 0 | 1 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 1 |

#### caddy

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 2 |
| support | 0 | 0 | 0 | 0 | 0 | 2 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 2 |

#### clickhouse

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 23 |
| support | 0 | 0 | 0 | 0 | 0 | 23 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 23 |

#### couchbase-server

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 22 |
| support | 0 | 0 | 0 | 0 | 0 | 22 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 22 |

#### debian

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 3 | 0 | 0 | 0 | 0 | 15 |
| support | 0 | 0 | 0 | 0 | 0 | 18 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 18 |

#### deno

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 11 |
| support | 0 | 0 | 0 | 0 | 0 | 11 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### django

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 23 | 0 | 0 |
| support | 0 | 0 | 0 | 23 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 23 |

#### dotnet

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 14 |
| support | 0 | 0 | 0 | 0 | 0 | 14 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 14 |

#### drupal

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 23 |
| support | 0 | 0 | 0 | 0 | 0 | 23 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 23 |

#### elixir

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 17 |
| support | 0 | 0 | 0 | 0 | 0 | 17 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 17 |

#### eslint

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 9 | 0 | 1 |
| support | 0 | 0 | 0 | 9 | 0 | 1 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 10 |

#### express

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 5 |
| support | 0 | 0 | 0 | 0 | 0 | 5 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 5 |

#### go

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 26 |
| support | 0 | 0 | 0 | 0 | 0 | 26 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 26 |

#### hibernate-orm

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 16 |
| support | 0 | 0 | 0 | 0 | 0 | 16 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 16 |

#### jquery

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 4 |

#### kubernetes

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 15 | 0 | 6 | 1 | 14 | 0 |
| support | 0 | 0 | 0 | 20 | 0 | 16 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 36 |

#### laravel

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 2 | 0 | 0 | 8 | 0 | 0 |
| support | 0 | 0 | 0 | 10 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 10 |

#### log4j

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 4 |

#### mariadb

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 31 |
| support | 0 | 0 | 0 | 0 | 0 | 31 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 31 |

#### mysql

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 23 |
| support | 0 | 0 | 0 | 0 | 0 | 23 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 23 |

#### nextjs

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 8 |
| support | 0 | 0 | 0 | 0 | 0 | 8 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 8 |

#### nodejs

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 22 | 0 | 1 | 0 | 4 | 3 |
| support | 0 | 0 | 0 | 23 | 0 | 7 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 30 |

#### nuxt

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 4 |

#### php

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 11 | 0 | 0 | 13 | 0 | 0 |
| support | 4 | 0 | 0 | 20 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 24 |

#### phpmyadmin

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 13 |
| support | 0 | 0 | 0 | 0 | 0 | 13 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 13 |

#### postgresql

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 30 | 0 | 0 | 0 | 0 | 3 |
| support | 0 | 0 | 0 | 0 | 0 | 33 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 33 |

#### powershell

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 11 |
| support | 0 | 0 | 0 | 0 | 0 | 11 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### protractor

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 7 |
| support | 0 | 0 | 0 | 0 | 0 | 7 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 7 |

#### python

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 13 | 5 | 0 | 5 | 1 | 0 |
| support | 0 | 0 | 0 | 10 | 0 | 14 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 24 |

#### rails

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 2 | 0 | 0 | 9 | 0 | 0 |
| support | 2 | 0 | 0 | 9 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### react-native

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 30 |
| support | 0 | 0 | 0 | 0 | 0 | 30 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 30 |

#### redis

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 13 |
| support | 0 | 0 | 0 | 0 | 0 | 13 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 13 |

#### rhel

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 3 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 7 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 7 |

#### ruby

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 9 | 0 | 2 | 5 | 1 | 0 |
| support | 0 | 0 | 0 | 0 | 0 | 17 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 17 |

#### spring-boot

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 1 | 0 | 0 | 17 | 3 | 0 |
| support | 0 | 0 | 0 | 0 | 0 | 21 |
| extendedSupport | 7 | 0 | 8 | 3 | 0 | 3 |

#### terraform

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 18 |
| support | 0 | 0 | 0 | 0 | 0 | 18 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 18 |

#### traefik

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 22 |
| support | 0 | 0 | 0 | 0 | 0 | 22 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 22 |

#### ubuntu

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 3 | 0 | 0 | 0 | 0 | 42 |
| support | 0 | 0 | 0 | 0 | 0 | 45 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 45 |

#### vue

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 15 |
| support | 0 | 0 | 0 | 0 | 0 | 15 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 15 |

#### zookeeper

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 7 |
| support | 0 | 0 | 0 | 0 | 0 | 7 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 7 |

### Disagreements

- **kubernetes 1.16, eol** — Ebb 2020-09-02, endoflife.date 2020-08-04. Awaiting vendor review. [vendor](https://kubernetes.io/releases/) · [vendor](https://kubernetes.io/releases/patch-releases/)
- **kubernetes 1.17, eol** — Ebb 2021-01-13, endoflife.date 2020-12-25. Awaiting vendor review. [vendor](https://kubernetes.io/releases/) · [vendor](https://kubernetes.io/releases/patch-releases/)
- **kubernetes 1.22, eol** — Ebb 2022-12-08, endoflife.date 2022-10-28. Awaiting vendor review. [vendor](https://kubernetes.io/releases/) · [vendor](https://kubernetes.io/releases/patch-releases/)
- **kubernetes 1.25, eol** — Ebb 2023-10-28, endoflife.date 2023-10-27. Awaiting vendor review. [vendor](https://kubernetes.io/releases/) · [vendor](https://kubernetes.io/releases/patch-releases/)
- **kubernetes 1.27, eol** — Ebb 2024-07-16, endoflife.date 2024-06-28. Awaiting vendor review. [vendor](https://kubernetes.io/releases/) · [vendor](https://kubernetes.io/releases/patch-releases/)
- **kubernetes 1.28, eol** — Ebb 2024-10-22, endoflife.date 2024-10-28. Awaiting vendor review. [vendor](https://kubernetes.io/releases/) · [vendor](https://kubernetes.io/releases/patch-releases/)
- **nodejs 11, eol** — Ebb 2019-06-01, endoflife.date 2019-06-30. Awaiting vendor review. [vendor](https://nodejs.org/en/about/eol) · [vendor](https://nodejs.org/en/about/previous-releases)
- **ruby 2.5, eol** — Ebb 2021-04-05, endoflife.date 2021-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](https://www.ruby-lang.org/en/downloads/branches/) · [Archive](https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml). [vendor](https://www.ruby-lang.org/en/downloads/branches/)
- **ruby 2.6, eol** — Ebb 2022-04-12, endoflife.date 2022-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](https://www.ruby-lang.org/en/downloads/branches/) · [Archive](https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml). [vendor](https://www.ruby-lang.org/en/downloads/branches/)
- **spring-boot 1.5, extendedSupport** — Ebb 2020-11-30, endoflife.date 2020-11-06. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/1.5.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-1.5.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.0, extendedSupport** — Ebb 2020-06-30, endoflife.date 2020-06-01. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.0.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.0.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.1, extendedSupport** — Ebb 2021-01-31, endoflife.date 2021-01-30. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.1.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.1.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.2, extendedSupport** — Ebb 2022-01-31, endoflife.date 2022-01-16. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.2.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.2.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.3, extendedSupport** — Ebb 2022-08-31, endoflife.date 2022-08-20. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.3.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.3.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.4, extendedSupport** — Ebb 2023-02-28, endoflife.date 2023-02-23. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.4.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.4.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.5, extendedSupport** — Ebb 2023-08-31, endoflife.date 2023-08-24. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.5.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.5.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.6, extendedSupport** — Ebb 2024-02-29, endoflife.date 2024-02-24. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.6.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.6.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)

<!-- accuracy-results:end -->

## Reproduce the benchmark

From the repository root, run `npm ci` and `npm run build`. The two commands in the results section replay the recorded comparison offline and regenerate the page.

The saved input retains the API fields used by the comparison, the SHA-256 of each original response, and its common fetch time. A new measurement starts with `node dist/tools/accuracy/fetch.js <snapshot.json>`, which reads the currently mapped products. Use the same bundled Ebb registry revision to reproduce the recorded comparison.
