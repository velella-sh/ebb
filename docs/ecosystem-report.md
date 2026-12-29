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
