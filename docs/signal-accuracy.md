---
title: "Accuracy of the quiet signal"
description: "Where the release line signal is wrong, measured against the official end dates in Ebb."
layout: doc
permalink: /signal-accuracy/
---

A [release line state](spec/line-states.md) says whether a line still releases. This page measures how often that disagrees with the official end dates in the Ebb registry. A state is an observation, never an end of life.

Measured on the crawl of 2026-12-27: [the comparison set](https://github.com/velella-sh/ebb/blob/main/metrics/precision/quiet-signal-set.json) and [all rates](https://github.com/velella-sh/ebb/blob/main/metrics/precision/quiet-signal.json).

## Where the signal is wrong

- **An ended line can still release.** 36 of 208 ended lines (17.3%) released within the last year. Vendors publish late patches after the end date.
- **It is late.** Of the lines that ended within the last year, 34 of 39 (87.2%) released within that year.
- **`quiet` alone misses almost every ended line.** A higher line turns an old line into `superseded`, so `quiet` misses 201 of 208 ended lines (96.6%). Treat `quiet` and `superseded` both as "no release for a year".
- **False alarms are not established.** Only 5 lines have an official end date in the future. None was flagged, but the 95% interval reaches 43.4%.

## Method

1. Take each release line of a crawled package: one major version, or one minor version below 1.0.
2. Look up every published stable version of the line in the registry rules. Only `end-of-life`, `end-of-support` and `scheduled-end-of-life` rules with a date count. Predicted dates are never read.
3. Label the line `supported` when a version has an end date after the observation day. Label it `ended` when every version has an end date on or before that day. Leave every other line out.
4. Flag a line when its newest release is at least the threshold old. A miss is an ended line that is not flagged. A false alarm is a supported line that is flagged.

The set holds 213 lines of 66 packages. 1318 lines had no official date and 75 were only partly dated, so they are left out.

## Rates by threshold

"No release" flags `quiet` and `superseded` lines. "Quiet only" flags `quiet` lines. The shipped states use 12 months.

| Months | No release: misses | No release: false alarms | Quiet only: misses | Quiet only: false alarms |
| ------ | ------------------ | ------------------------ | ------------------ | ------------------------ |
| 6      | 26 of 208 (12.5%)  | 0 of 5                   | 201 of 208 (96.6%) | 0 of 5                   |
| 12     | 36 of 208 (17.3%)  | 0 of 5                   | 201 of 208 (96.6%) | 0 of 5                   |
| 18     | 47 of 208 (22.6%)  | 0 of 5                   | 203 of 208 (97.6%) | 0 of 5                   |
| 24     | 58 of 208 (27.9%)  | 0 of 5                   | 204 of 208 (98.1%) | 0 of 5                   |
| 36     | 75 of 208 (36.1%)  | 0 of 5                   | 205 of 208 (98.6%) | 0 of 5                   |

## Rates by ecosystem

"No release" at 12 months.

| Registry  | Packages | Misses            | False alarms |
| --------- | -------- | ----------------- | ------------ |
| npm       | 21       | 28 of 115 (24.3%) | 0 of 2       |
| NuGet     | 2        | 2 of 8 (25.0%)    | none labelled |
| Packagist | 35       | 4 of 49 (8.2%)    | 0 of 2       |
| PyPI      | 7        | 2 of 36 (5.6%)    | none labelled |
| RubyGems  | 1        | none labelled     | 0 of 1       |
| crates.io | 0        | none labelled     | none labelled |

## Limits

- The set covers only packages whose vendors publish end dates. These are mostly large frameworks, which behave unlike small libraries.
- Lines are not independent. One vendor schedule dates many packages at once, such as the Angular packages or the Laravel components, so the intervals are narrower than the evidence supports.
- Lines below 1.0 are 51 lines of only 5 packages.
- A line with an undated release, and no recent one, is not in the set.
- The measure says nothing about lines without an official date, which is where the signal is most used.

## Reproduce

The rates follow from the committed set, offline:

```bash
npm ci && npm run build
node dist/tools/precision/quiet-signal.js
```

To build a new set, download the artifacts of a [registry crawl](registry-crawl.md) run and name that run. GitHub keeps the artifacts for 90 days; the set records the SHA-256 of each crawl file.

```bash
gh run download <run-id> --repo velella-sh/ebb --dir crawl
node dist/tools/precision/quiet-signal.js build crawl <run-url>
```
