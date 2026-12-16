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

Ebb bundled data 2026.12.04 · endoflife.date fetched 2026-12-05T00:06:21.327Z

- Compared **98** of **1875** rows across **37** mapped products.
- Exact-day agreement was **83.7%** (82/98).
- Agreement including coarser dates was **88.8%** (87/98).
- [Download the raw benchmark JSON](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/2026-12.json).

- Reproduce this report with `node dist/tools/accuracy/compare.js metrics/accuracy/endoflife-2026-12.json metrics/accuracy/2026-12.json --recorded` and `node dist/tools/accuracy/page.js metrics/accuracy/2026-12.json`.

### Outcomes

| Outcome | Rows |
| --- | ---: |
| Agree | 82 |
| Agree at coarser precision | 5 |
| Differ | 11 |
| Missing in Ebb | 298 |
| Missing in endoflife.date | 3 |
| Not comparable | 1476 |

### Results by product

#### alpine-linux

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 5 | 0 | 0 | 0 | 0 | 28 |
| support | 0 | 0 | 0 | 0 | 0 | 33 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 33 |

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

#### drupal

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 21 |
| support | 0 | 0 | 0 | 0 | 0 | 21 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 21 |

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

#### go

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 26 |
| support | 0 | 0 | 0 | 0 | 0 | 26 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 26 |

#### kubernetes

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 8 | 0 | 0 | 14 | 0 | 0 |
| support | 0 | 0 | 0 | 20 | 0 | 2 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 22 |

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
| eol | 9 | 0 | 0 | 14 | 1 | 3 |
| support | 0 | 0 | 0 | 23 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 27 |

#### php

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 10 | 0 | 0 | 14 | 0 | 0 |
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
| eol | 6 | 0 | 0 | 24 | 0 | 3 |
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
| eol | 0 | 0 | 0 | 0 | 0 | 29 |
| support | 0 | 0 | 0 | 0 | 0 | 29 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 29 |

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
| eol | 7 | 0 | 3 | 6 | 1 | 0 |
| support | 0 | 0 | 0 | 0 | 0 | 17 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 17 |

#### spring-boot

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 1 | 0 | 0 | 17 | 0 | 0 |
| support | 0 | 0 | 0 | 0 | 0 | 18 |
| extendedSupport | 7 | 0 | 8 | 3 | 0 | 0 |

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

#### vue

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 15 |
| support | 0 | 0 | 0 | 0 | 0 | 15 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 15 |

#### zookeeper

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 6 |
| support | 0 | 0 | 0 | 0 | 0 | 6 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 6 |

### Disagreements

- **ruby 2.5, eol** — Ebb 2021-04-05, endoflife.date 2021-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](https://www.ruby-lang.org/en/downloads/branches/) · [Archive](https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml). [vendor](https://www.ruby-lang.org/en/downloads/branches/)
- **ruby 2.6, eol** — Ebb 2022-04-12, endoflife.date 2022-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](https://www.ruby-lang.org/en/downloads/branches/) · [Archive](https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml). [vendor](https://www.ruby-lang.org/en/downloads/branches/)
- **ruby 3.2, eol** — Ebb 2026-04-01, endoflife.date 2026-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](https://www.ruby-lang.org/en/downloads/branches/) · [Archive](https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml). [vendor](https://www.ruby-lang.org/en/downloads/branches/)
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
