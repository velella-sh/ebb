---
title: Depth-first roadmap review
description: Rule coverage, date agreement and maintenance evidence from Ebb 0.2.3 through the 0.2.8 candidate.
layout: doc
permalink: /depth-review/
---

The [candidate](https://github.com/velella-sh/ebb/commit/6edd7425ad883deaf73f6b44a72577c25398ad94) adds structured successors to a net 13 more rules than v0.2.7 with the same rule count. The installed reader also avoided two false alarms on Maven boundary cases. These improvements support work on existing coverage. The measurements cannot establish how much maintainer time that work saved.

All 11 acceptance checks passed in the [v0.2.7 candidate asset](https://github.com/velella-sh/ebb/releases/download/v0.2.7/candidate-v0.2.7.json). The Node 24 check on the tagged commit took 325 seconds. This measures a single CI step. The [v0.2.7 verification issue](https://github.com/velella-sh/ebb/issues/2446) tracks publication checks separately.

## Release evidence

| Source | Rules | Distinct purls | Distribution | Helm | Benchmark date | Dates agreed / compared | Weekly npm downloads |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| [v0.2.3](https://github.com/velella-sh/ebb/tree/a1ee32ba0620166be772ef02618a9d753b9d99b3/registry) | 2944 | 2011 | 0 | 40 | 2026-12-05 | 76/87 | Unavailable |
| [v0.2.4](https://github.com/velella-sh/ebb/tree/6ec2f5d77f5cc672416b22481802a6d461d9b7df/registry) | 2944 | 2011 | 0 | 40 | 2026-12-05 | 76/87 | 1643 |
| [v0.2.5](https://github.com/velella-sh/ebb/tree/3bd1f2050f1f6c4ecf33bd7932a7009c2066dc0d/registry) | 3064 | 2052 | 119 | 40 | 2026-12-16 | 137/154 | 2223 |
| [v0.2.6](https://github.com/velella-sh/ebb/tree/3eb47461c19755e87830ccb2c60f421c52004f10/registry) | 3064 | 2052 | 119 | 40 | 2026-12-16 | 137/154 | 2223 |
| [v0.2.7](https://github.com/velella-sh/ebb/tree/6df3b43e20e662e71f2014e517fec5216eb6bec0/registry) | 3064 | 2052 | 119 | 40 | 2026-12-16 | 137/154 | Unavailable |
| [v0.2.8 candidate](https://github.com/velella-sh/ebb/tree/6edd7425ad883deaf73f6b44a72577c25398ad94/registry) | 3064 | 2052 | 119 | 40 | 2026-12-16 | 137/154 | Unavailable |

Counts include registry shards and use exact package URL strings. [Distribution packages](https://github.com/velella-sh/ebb/issues/2066) and [Helm charts](https://github.com/velella-sh/ebb/issues/2067) were approved exceptions to the v0.2.4 depth-first policy. Helm rules were already present at the start. Distribution rules first appear in this series at v0.2.5. The [growth snapshots](https://github.com/velella-sh/ebb/blob/6edd7425ad883deaf73f6b44a72577c25398ad94/metrics/growth/releases.json) measure package downloads across versions while each release was latest. Their seven-day windows overlap.

The [date benchmark](accuracy.md) compares aligned dates, including agreement at coarser precision. Repeated dates reuse a measurement. The comparison set changed, so the ratios cannot establish a trend in overall accuracy. The [precision sample](https://github.com/velella-sh/ebb/blob/6edd7425ad883deaf73f6b44a72577c25398ad94/metrics/precision/2026-12-19.json) records 421 confirmations across 1238 sampled entries. There is no independent sample for every release.

## Maintenance and automation

On 2026-12-19, [successor evidence](https://github.com/velella-sh/ebb/blob/6edd7425ad883deaf73f6b44a72577c25398ad94/metrics/coverage/successors.json) showed 1566 structured successors at v0.2.7 and 1579 in the candidate. Another 1147 rules have evidence of absence and 338 remain unresolved. The unresolved count measures outstanding review work. Maintainer hours and monetary costs are unavailable.

The [weekly pipeline summary](https://github.com/velella-sh/ebb/blob/6edd7425ad883deaf73f6b44a72577c25398ad94/metrics/pipeline/summary.json) ending 2026-12-19 reports 48 runs, 0 reruns, 0 automatic repairs and 1 disabled importer. Per-release automation costs are unavailable.

## Installed reader

| Package | False positives / expected negatives | Intended warnings retained |
| --- | --- | --- |
| npm 0.2.7 | 2/12 (16.7%) | 36/36 |
| Candidate | 0/12 (0%) | 36/36 |

The [targeted canary](https://github.com/velella-sh/ebb/blob/6edd7425ad883deaf73f6b44a72577c25398ad94/metrics/precision/false-positive-hunt.md) tests specific boundaries. It cannot estimate production prevalence. The candidate represents a development snapshot before release verification.

## Reproduce

After `npm run build`, run `node dist/tools/release/depth-review.js` to render the page from the [recorded totals](https://github.com/velella-sh/ebb/blob/main/metrics/milestones/0.2.8.json). To rebuild the totals from a full checkout with tags, download the v0.2.7 candidate asset linked above and append `--replay candidate-v0.2.7.json` to the command.
