---
title: "Accuracy of trees at a date"
description: "How far resolved dependency trees differ from real npm, pip and Cargo installs."
layout: doc
permalink: /tree-accuracy/
---

A [tree at a date](spec/tree-at-date.md) is resolved from registry metadata. This page measures how far it differs from what npm, pip and Cargo select for the same package on the same day.

Measured with the registries pinned to 2026-12-28: [every tree](https://github.com/velella-sh/ebb/blob/main/metrics/tree-accuracy/evidence.json) and [all rates](https://github.com/velella-sh/ebb/blob/main/metrics/tree-accuracy/report.json).

## Difference per ecosystem

| Registry | Trees compared | Identical | Installed found | Resolved installed |
| --- | --- | --- | --- | --- |
| npm | 4 of 4 | 75.0% | 92.5% of 40 | 100.0% of 37 |
| pypi | 3 of 4 | 100.0% | 100.0% of 62 | 100.0% of 62 |
| cargo | 4 of 4 | 25.0% | 52.6% of 78 | 100.0% of 41 |

Identical means both sides have the same set of package versions. Installed found is the share of really installed package versions that the resolved tree has. Resolved installed is the reverse share. A tree is not compared when the real installer failed or a registry could not be read; the evidence file gives the reason.

## Causes

| Registry | Side | Cause | Package versions |
| --- | --- | --- | --- |
| npm | Missing | `npm-peer` | 3 |
| cargo | Missing | `cargo-custom-features` | 20 |
| cargo | Missing | `under-another-difference` | 17 |

| Cause | Meaning |
| --- | --- |
| `root-version` | The installer chose another version of the requested package, so the whole tree is counted here |
| `different-version` | Both sides have the package at different versions: installers deduplicate and backtrack, and each resolved edge takes the highest match |
| `under-another-difference` | The package sits below a branch that already differs |
| `only-in-resolved` | The installer did not select the package at all |
| Other names | The omission the resolver reported for that package, as in the [resolution limits](spec/tree-at-date.md) |

## Method

The [tree accuracy workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/tree-accuracy.yml) takes an evenly spaced sample of the [crawl cohort](registry-crawl.md) on a disposable darwin-arm64 runner. No package code runs: npm installs with scripts disabled, pip resolves wheels only, and Cargo writes a lockfile and lists its normal dependencies without building.

The resolved side reads the same registry records through the same graph builder as a data release. It reads every dependency it asks for, so packages outside the crawl cohort do not add differences here; in a published graph they are missing. Registry records are read on the day of the run, so a later yank or removal can change a repeated result. The rates can be recomputed from the recorded trees without the network:

```bash
npm run build
node dist/tools/tree-accuracy/harness.js report
```
