---
title: How much of npm sits on old lines
description: "Method, sample, raw data and estimated results: how many widely downloaded npm packages bring old release lines into their dependency tree."
layout: doc
permalink: /ecosystem-report/
---

## Question

Of the most downloaded npm packages, how many bring at least one release on an old line into
their runtime dependency tree on one day?

## Method

This section was committed before the first results were computed.

**Sample.** The npm names of the [registry crawl](registry-crawl.md#cohort): the 61,000 most
downloaded packages recorded in `metrics/coverage/top-packages.json.gz`. It is a popularity sample,
not a random one. The results say nothing about npm packages outside it.

**Data and date.** One finished crawl of those names. The command pins the crawl run and the SHA-256
of its npm file, and the report day is the UTC day the crawl started.

**Root.** The newest release of each package, preferring a final release over a prerelease.

**Tree.** The [dependency tree at a date](spec/tree-at-date.md) of the root: runtime dependencies,
each requirement resolved to the highest published version that matches it. Optional and peer
dependencies are left out. It is a projection from registry metadata, not an install.

**Old line.** A release line is one major version, or one minor version below 1.0. A line is
[old](spec/line-states.md) when it had no release for a year: `superseded` when a higher stable line
exists, `quiet` otherwise. Neither means end of life, and the report recommends no change. A line
that cannot be dated counts as not old.

**Counts.** The root is not counted: only its dependencies are. A release that a tree reaches
through several paths counts once. The report gives the number of packages whose tree has at least
one release on an old line, split into superseded and quiet, over all sampled packages that could be
resolved and over those with at least one dependency. It also gives how many trees hold a release
whose requirements the crawl lacks or cannot resolve, such as a package outside the sample, because
those trees can hide old lines. The unresolved half of that count was added after the first run.

The numbers are **estimates**. How closely these trees match real installs has
[not been measured](https://github.com/velella-sh/ebb/issues/3264).

## Results

**Estimates**, from registry data of **2026-12-29**. They describe the sample, not all of npm.

Of 61,000 sampled packages, 60,359 could be resolved. 39,017 of those have at least one dependency.

| Trees with | Packages | Of resolved (60,359) | Of those with dependencies (39,017) |
| --- | ---: | ---: | ---: |
| At least one release on an old line | 31,913 | 52.9% | 81.8% |
| At least one on a superseded line | 22,410 | 37.1% | 57.4% |
| Old lines that are all quiet | 9,503 | 15.7% | 24.4% |

6,128 trees have requirements the crawl lacks or cannot resolve. What is left out of them could only
raise the counts with old lines. How far the projection itself differs from real installs is unmeasured.

## Raw data

- [One row per package](https://github.com/velella-sh/ebb/blob/main/metrics/ecosystem-report/npm-packages.jsonl.gz):
  `name`, resolved `version`, number of `dependencies`, how many are on `superseded` and `quiet` lines,
  and whether the tree is `incomplete`.
- [Totals](https://github.com/velella-sh/ebb/blob/main/metrics/ecosystem-report/npm.json)
- [Pinned input](https://github.com/velella-sh/ebb/blob/main/metrics/ecosystem-report/pin.json)

## Reproduce

With about 16 GB of memory:

```bash
npm ci
gh run download 52540430675 --repo velella-sh/ebb --name registry-crawl-npm --dir crawl
npm run report:ecosystem -- crawl
```

The command stops when `npm.jsonl.gz` does not match the pinned SHA-256. GitHub keeps the crawl file
for 90 days; after that the totals can still be recomputed from the rows.
