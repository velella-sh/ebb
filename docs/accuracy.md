---
layout: doc
title: Lifecycle date benchmark
permalink: /accuracy/
---

# Lifecycle date benchmark

This benchmark compares Ebb and endoflife.date by product, release cycle, and date field. The alias registry supplies product identifiers. The [method mapping](https://github.com/velella-sh/ebb/blob/main/tools/accuracy/mapping.json) chooses the Ebb identity, lifecycle events, and vendor policy for each product. It records why a phase is excluded when the meanings cannot be aligned with confidence.

The API's `eolFrom`, `eoasFrom`, and `eoesFrom` fields correspond to the benchmark's `eol`, `support`, and `extendedSupport` fields. The comparison uses the matching Ebb rules' deadlines and keeps their IDs and source links. For a rule covering several lines, only an explicit line deadline counts for an individual line. If Ebb returns conflicting dates, the row is not comparable. An absent date is missing evidence, and a row with no dates on either side is not comparable.

Agreement means the same day. When at least one source provides a month or year, agreement at coarser precision compares only the documented common precision. The agreement-rate denominator counts rows with usable dates on both sides and an aligned definition. Rows with missing or non-comparable data are counted separately and excluded from both rates.

An endoflife.date value never becomes evidence for an Ebb rule. Each disagreement is reviewed using the vendor's statement. The raw report preserves both values and identifies the Ebb rules and sources behind its date.

## Recorded results

<!-- accuracy-results:start -->

Ebb bundled data 2026.12.04 · endoflife.date fetched 2026-12-05T00:06:21.327Z

- Compared **87** of **1701** rows across **34** mapped products.
- Exact-day agreement was **81.6%** (71/87).
- Agreement including coarser dates was **87.4%** (76/87).
- [Download the raw benchmark JSON](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/2026-12.json).

- Reproduce this report with `node dist/tools/accuracy/compare.js metrics/accuracy/endoflife-2026-12.json metrics/accuracy/2026-12.json` and `node dist/tools/accuracy/page.js metrics/accuracy/2026-12.json`.

### Outcomes

| Outcome | Rows |
| --- | ---: |
| Agree | 71 |
| Agree at coarser precision | 5 |
| Differ | 11 |
| Missing in Ebb | 298 |
| Missing in endoflife.date | 3 |
| Not comparable | 1313 |

### Results by product

| Product | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| angular | 0 | 0 | 0 | 28 | 0 | 14 |
| apache-couchdb | 0 | 0 | 0 | 0 | 0 | 33 |
| bun | 0 | 0 | 0 | 0 | 0 | 3 |
| caddy | 0 | 0 | 0 | 0 | 0 | 6 |
| clickhouse | 0 | 0 | 0 | 0 | 0 | 69 |
| couchbase-server | 0 | 0 | 0 | 0 | 0 | 66 |
| deno | 0 | 0 | 0 | 0 | 0 | 33 |
| django | 0 | 0 | 0 | 46 | 0 | 23 |
| drupal | 0 | 0 | 0 | 0 | 0 | 63 |
| elixir | 0 | 0 | 0 | 0 | 0 | 51 |
| eslint | 0 | 0 | 0 | 18 | 0 | 12 |
| go | 0 | 0 | 0 | 0 | 0 | 78 |
| kubernetes | 8 | 0 | 0 | 34 | 0 | 24 |
| laravel | 2 | 0 | 0 | 18 | 0 | 10 |
| log4j | 0 | 0 | 0 | 0 | 0 | 12 |
| mariadb | 0 | 0 | 0 | 0 | 0 | 93 |
| mysql | 0 | 0 | 0 | 0 | 0 | 69 |
| nextjs | 0 | 0 | 0 | 0 | 0 | 24 |
| nodejs | 9 | 0 | 0 | 37 | 1 | 34 |
| php | 14 | 0 | 0 | 34 | 0 | 24 |
| phpmyadmin | 0 | 0 | 0 | 0 | 0 | 39 |
| postgresql | 6 | 0 | 0 | 24 | 0 | 69 |
| powershell | 0 | 0 | 0 | 0 | 0 | 33 |
| protractor | 0 | 0 | 0 | 0 | 0 | 21 |
| python | 13 | 5 | 0 | 15 | 1 | 38 |
| rails | 4 | 0 | 0 | 18 | 0 | 11 |
| react-native | 0 | 0 | 0 | 0 | 0 | 87 |
| redis | 0 | 0 | 0 | 0 | 0 | 39 |
| ruby | 7 | 0 | 3 | 6 | 1 | 34 |
| spring-boot | 8 | 0 | 8 | 20 | 0 | 18 |
| terraform | 0 | 0 | 0 | 0 | 0 | 54 |
| traefik | 0 | 0 | 0 | 0 | 0 | 66 |
| vue | 0 | 0 | 0 | 0 | 0 | 45 |
| zookeeper | 0 | 0 | 0 | 0 | 0 | 18 |

### Disagreements

- **ruby 2.5, eol** — Ebb 2021-04-05, endoflife.date 2021-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](<https://www.ruby-lang.org/en/downloads/branches/>) · [Archive](<https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml>). [vendor](<https://www.ruby-lang.org/en/downloads/branches/>)
- **ruby 2.6, eol** — Ebb 2022-04-12, endoflife.date 2022-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](<https://www.ruby-lang.org/en/downloads/branches/>) · [Archive](<https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml>). [vendor](<https://www.ruby-lang.org/en/downloads/branches/>)
- **ruby 3.2, eol** — Ebb 2026-04-01, endoflife.date 2026-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](<https://www.ruby-lang.org/en/downloads/branches/>) · [Archive](<https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml>). [vendor](<https://www.ruby-lang.org/en/downloads/branches/>)
- **spring-boot 1.5, extendedSupport** — Ebb 2020-11-30, endoflife.date 2020-11-06. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](<https://api.spring.io/projects/spring-boot/generations/1.5.x>) · [Archive](<https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-1.5.json>). [vendor](<https://spring.io/projects/spring-boot#support>) · [vendor](<https://github.com/spring-projects/spring-boot/wiki/Supported-Versions>)
- **spring-boot 2.0, extendedSupport** — Ebb 2020-06-30, endoflife.date 2020-06-01. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](<https://api.spring.io/projects/spring-boot/generations/2.0.x>) · [Archive](<https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.0.json>). [vendor](<https://spring.io/projects/spring-boot#support>) · [vendor](<https://github.com/spring-projects/spring-boot/wiki/Supported-Versions>)
- **spring-boot 2.1, extendedSupport** — Ebb 2021-01-31, endoflife.date 2021-01-30. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](<https://api.spring.io/projects/spring-boot/generations/2.1.x>) · [Archive](<https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.1.json>). [vendor](<https://spring.io/projects/spring-boot#support>) · [vendor](<https://github.com/spring-projects/spring-boot/wiki/Supported-Versions>)
- **spring-boot 2.2, extendedSupport** — Ebb 2022-01-31, endoflife.date 2022-01-16. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](<https://api.spring.io/projects/spring-boot/generations/2.2.x>) · [Archive](<https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.2.json>). [vendor](<https://spring.io/projects/spring-boot#support>) · [vendor](<https://github.com/spring-projects/spring-boot/wiki/Supported-Versions>)
- **spring-boot 2.3, extendedSupport** — Ebb 2022-08-31, endoflife.date 2022-08-20. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](<https://api.spring.io/projects/spring-boot/generations/2.3.x>) · [Archive](<https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.3.json>). [vendor](<https://spring.io/projects/spring-boot#support>) · [vendor](<https://github.com/spring-projects/spring-boot/wiki/Supported-Versions>)
- **spring-boot 2.4, extendedSupport** — Ebb 2023-02-28, endoflife.date 2023-02-23. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](<https://api.spring.io/projects/spring-boot/generations/2.4.x>) · [Archive](<https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.4.json>). [vendor](<https://spring.io/projects/spring-boot#support>) · [vendor](<https://github.com/spring-projects/spring-boot/wiki/Supported-Versions>)
- **spring-boot 2.5, extendedSupport** — Ebb 2023-08-31, endoflife.date 2023-08-24. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](<https://api.spring.io/projects/spring-boot/generations/2.5.x>) · [Archive](<https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.5.json>). [vendor](<https://spring.io/projects/spring-boot#support>) · [vendor](<https://github.com/spring-projects/spring-boot/wiki/Supported-Versions>)
- **spring-boot 2.6, extendedSupport** — Ebb 2024-02-29, endoflife.date 2024-02-24. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](<https://api.spring.io/projects/spring-boot/generations/2.6.x>) · [Archive](<https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.6.json>). [vendor](<https://spring.io/projects/spring-boot#support>) · [vendor](<https://github.com/spring-projects/spring-boot/wiki/Supported-Versions>)

<!-- accuracy-results:end -->

## Reproduce the benchmark

From the repository root, run `npm ci` and `npm run build`. The two commands in the results section replay the recorded comparison offline and regenerate the page.

The saved input retains the API fields used by the comparison, the SHA-256 of each original response, and its common fetch time. A new measurement starts with `node dist/tools/accuracy/fetch.js <snapshot.json>`, which reads the currently mapped products. Use the same bundled Ebb registry revision to reproduce the recorded comparison.
