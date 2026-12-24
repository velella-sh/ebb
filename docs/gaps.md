---
title: Coverage gaps
description: Evidence-backed lifecycle coverage and review gaps from the signed Ebb report.
layout: doc
permalink: /gaps/
---

Choose a row with a primary source and follow the [add a product guide](https://velella.sh/ebb/add-a-product/) or use the [new product request form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml). If a row already has a request, open it to see its status. A text successor remains a candidate for review until its target and lifecycle evidence are verified. See the [data coverage report](https://velella.sh/ebb/coverage-report/) for the measures and denominators.

Flagged top-package rows carry the observed registry status and rank. The [coverage report](https://velella.sh/ebb/coverage-report/) documents how each monthly sample is measured.

<!-- discovery:start -->

## Weekly dependency gaps

Routed counts new package identities sent to importers. Closed counts packages where an importer drafted a rule or confirmed no lifecycle event. Drafts still need evidence review. Three failed checks on distinct days count as a repeated failure and stay outside the closed total. Unmatched counts distinct packages seen this week with no applicable importer.

| Week of (UTC) | Routed | Closed | Drafted | No event | Repeated failures | Unmatched |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-21 | 37 | 6636 | 60 | 6576 | 0 | 414 |
| 2026-12-14 | 8684 | 0 | 0 | 0 | 0 | 431 |

[Unmatched types](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/unmatched-types.json) · [Candidate sources and outcomes](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/gap-candidates.jsonl) · [Excluded packages](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/gap-excluded.jsonl) · [Weekly totals](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/top-gaps.json)

<!-- discovery:end -->

<!-- coverage:begin -->

Reference date 2026-12-24 UTC · Signed data 2026.12.19

## Coverage of flagged top packages

Package flags were checked on 2026-12-05 UTC against checkout `471bdaf2737e31907d6f3a817402068b3f13e7b2` (site data pin 2026.12.04).

- npm: 4 of 8 flagged packages covered (50.0%). Sample: 1000 packages, 0 unavailable or without a reported status. Ranking snapshot 2026-12-05, SHA-256 `5eb065b43fffd68cc689ee13ea8e53b789d2190bb671afddaa6e141345b3bb5c`.
- PyPI: 0 of 3 flagged packages covered (0.0%). Sample: 1000 packages, 0 unavailable or without a reported status. Ranking snapshot 2026-12-01, SHA-256 `d502e930718526669932733ad284d921e2bcd6b315148c810382a9d20113c9e0`.

## Runtime release lines (19)

| Component | Reason | Starting evidence | Contribution |
| --- | --- | --- | --- |
| java 27 | month-precision end 2027-03 needs endOfLifeMonth=2027-03 on the covering scheduled rule | [Source](https://adoptium.net/support/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux-cip 4.19 | month-precision end 2029-01 needs endOfLifeMonth=2029-01 on the covering scheduled rule | [Source](https://wiki.linuxfoundation.org/civilinfrastructureplatform/start) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux-cip 4.4 | month-precision end 2027-01 needs endOfLifeMonth=2027-01 on the covering scheduled rule | [Source](https://wiki.linuxfoundation.org/civilinfrastructureplatform/start) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux-cip 5.10 | month-precision end 2031-01 needs endOfLifeMonth=2031-01 on the covering scheduled rule | [Source](https://wiki.linuxfoundation.org/civilinfrastructureplatform/start) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux-cip 6.1 | month-precision end 2033-08 needs endOfLifeMonth=2033-08 on the covering scheduled rule | [Source](https://wiki.linuxfoundation.org/civilinfrastructureplatform/start) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux-cip 6.12 | month-precision end 2035-06 needs endOfLifeMonth=2035-06 on the covering scheduled rule | [Source](https://wiki.linuxfoundation.org/civilinfrastructureplatform/start) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux 5.10 | month-precision end 2026-12 needs endOfLifeMonth=2026-12 on the covering scheduled rule | [Source](https://www.kernel.org/releases.html) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux 5.15 | month-precision end 2026-12 needs endOfLifeMonth=2026-12 on the covering scheduled rule | [Source](https://www.kernel.org/releases.html) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux 6.1 | month-precision end 2027-12 needs endOfLifeMonth=2027-12 on the covering scheduled rule | [Source](https://www.kernel.org/releases.html) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux 6.12 | month-precision end 2028-12 needs endOfLifeMonth=2028-12 on the covering scheduled rule | [Source](https://www.kernel.org/releases.html) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux 6.18 | month-precision end 2028-12 needs endOfLifeMonth=2028-12 on the covering scheduled rule | [Source](https://www.kernel.org/releases.html) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| linux 6.6 | month-precision end 2027-12 needs endOfLifeMonth=2027-12 on the covering scheduled rule | [Source](https://www.kernel.org/releases.html) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| python 3.11 | month-precision end 2027-10 needs endOfLifeMonth=2027-10 on the covering scheduled rule | [Source](https://devguide.python.org/versions/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| python 3.12 | month-precision end 2028-10 needs endOfLifeMonth=2028-10 on the covering scheduled rule | [Source](https://devguide.python.org/versions/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| python 3.13 | month-precision end 2029-10 needs endOfLifeMonth=2029-10 on the covering scheduled rule | [Source](https://devguide.python.org/versions/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| python 3.14 | month-precision end 2030-10 needs endOfLifeMonth=2030-10 on the covering scheduled rule | [Source](https://devguide.python.org/versions/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| python 3.15 | month-precision end 2031-10 needs endOfLifeMonth=2031-10 on the covering scheduled rule | [Source](https://devguide.python.org/versions/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| python 3.16 | month-precision end 2032-10 needs endOfLifeMonth=2032-10 on the covering scheduled rule | [Source](https://devguide.python.org/versions/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| scala 3.3 | month-precision end 2027-09 needs endOfLifeMonth=2027-09 on the covering scheduled rule | [Source](https://www.scala-lang.org/development/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |

## Text-only successors (0)

No gaps were recorded in this category.

## Rules due for review (0)

No gaps were recorded in this category.

## Unreachable evidence (0)

No gaps were recorded in this category.

## Requested products without rules (0)

No gaps were recorded in this category.

## Flagged top packages without a matching rule (7)

| Component | Reason | Starting evidence | Contribution |
| --- | --- | --- | --- |
| pkg&#58;npm/angular | Rank 502 · 1.8.3 · deprecated&#58; For the actively supported Angular, see https&#58;//www.npmjs.com/package/@angular/core. AngularJS support has officially ended. For extended AngularJS support options, see https&#58;//goo.gle/angularjs-path-forward. | [Source](https://registry.npmjs.org/angular/latest) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| pkg&#58;npm/apollo-server | Rank 541 · 3.13.0 · deprecated&#58; The \`apollo-server\` package is part of Apollo Server v2 and v3, which are now end-of-life (as of October 22nd 2023 and October 22nd 2024, respectively). This package's functionality is now found in the \`@apollo/server\` package. See https&#58;//www.apollographql.com/docs/apollo-server/previous-versions/ for more details. | [Source](https://registry.npmjs.org/apollo-server/latest) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| pkg&#58;npm/aws-sdk | Rank 545 · 2.1693.0 · deprecated&#58; The AWS SDK for JavaScript (v2) has reached end-of-support, and no longer receives updates. Please migrate your code to use AWS SDK for JavaScript (v3). More info https&#58;//a.co/cUPnyil | [Source](https://registry.npmjs.org/aws-sdk/latest) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| pkg&#58;npm/axios-retry | Rank 548 · 4.5.0 · deprecated&#58; axios-retry is no longer maintained. See https&#58;//github.com/softonic/axios-retry for alternatives. | [Source](https://registry.npmjs.org/axios-retry/latest) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| pkg&#58;pypi/rsa | Rank 183 · 4.9.1 · archived | [Source](https://pypi.org/simple/rsa/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| pkg&#58;pypi/langchain-community | Rank 683 · 0.4.2 · archived | [Source](https://pypi.org/simple/langchain-community/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |
| pkg&#58;pypi/adal | Rank 807 · 1.2.7 · archived | [Source](https://pypi.org/simple/adal/) | [New product form](https://github.com/velella-sh/ebb/issues/new?template=new-product.yml) |

<!-- coverage:end -->
