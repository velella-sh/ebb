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
| npm | 97 of 100 | 63.9% | 39.1% of 4323 | 99.0% of 1706 |
| pypi | 89 of 100 | 76.4% | 84.6% of 1279 | 97.1% of 1114 |
| cargo | 97 of 100 | 28.9% | 31.7% of 3024 | 99.7% of 961 |

Identical means both sides have the same set of package versions. Installed found is the share of really installed package versions that the resolved tree has. Resolved installed is the reverse share. A tree is not compared when the real installer failed or a registry could not be read; the evidence file gives the reason.

## Causes

A missing package without an omission of its own counts under the cause of the nearest installed package that depends on it.

| Registry | Side | Cause | Package versions |
| --- | --- | --- | --- |
| npm | Missing | `node-limit` | 1342 |
| npm | Missing | `npm-peer` | 1135 |
| npm | Missing | `different-version` | 82 |
| npm | Missing | `root-version` | 65 |
| npm | Missing | `npm-optional` | 10 |
| npm | Extra | `different-version` | 13 |
| npm | Extra | `root-version` | 4 |
| pypi | Missing | `python-marker-unavailable` | 66 |
| pypi | Missing | `under-another-difference` | 62 |
| pypi | Missing | `python-extra` | 39 |
| pypi | Missing | `root-version` | 27 |
| pypi | Missing | `node-limit` | 2 |
| pypi | Missing | `different-version` | 1 |
| pypi | Extra | `root-version` | 22 |
| pypi | Extra | `different-version` | 6 |
| pypi | Extra | `only-in-resolved` | 4 |
| cargo | Missing | `cargo-custom-features` | 1597 |
| cargo | Missing | `cargo-optional` | 226 |
| cargo | Missing | `cargo-target` | 144 |
| cargo | Missing | `node-limit` | 61 |
| cargo | Missing | `different-version` | 38 |
| cargo | Extra | `different-version` | 3 |

| Cause | Meaning |
| --- | --- |
| `root-version` | The installer chose another version of the requested package, so the whole tree is counted here |
| `different-version` | Both sides have the package at different versions: installers deduplicate and backtrack, and each resolved edge takes the highest match |
| `under-another-difference` | The package sits below a branch that already differs and no omission explains that branch |
| `only-in-resolved` | The installer did not select the package at all |
| Other names | The omission the resolver reported for that package, as in the [resolution limits](spec/tree-at-date.md) |

## Method

The [tree accuracy workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/tree-accuracy.yml) takes an evenly spaced sample of the [crawl cohort](registry-crawl.md) on a disposable linux-x64 runner. No package code runs: npm installs with scripts disabled, pip resolves wheels only, and Cargo writes a lockfile and lists its normal dependencies without building.

The resolved side reads the same registry records through the same graph builder as a data release. It reads every dependency it asks for, so packages outside the crawl cohort do not add differences here; in a published graph they are missing. Registry records are read on the day of the run, so a later yank or removal can change a repeated result. The rates can be recomputed from the recorded trees without the network:

```bash
npm run build
node dist/tools/tree-accuracy/harness.js report
```
