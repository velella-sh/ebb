---
title: Dependency tree badge
description: Show in a README how many of an npm package's dependencies are on old release lines, and what that number counts.
layout: doc
permalink: /tree-badge/
---

The badge reads `dependencies on old lines · 3 of 120 · 2026-12-29`: of 120 releases that the package brings in, 3 are on an old line, in the registry data of that day.

## Add the badge

Replace `express` with your npm package name, in both places. Keep the scope as a path segment, as in `/badges/tree/npm/@scope/name.svg`. The link takes readers to this page.

```markdown
[![Dependencies on old release lines](https://velella.sh/ebb/api/v1/badges/tree/npm/express.svg)](https://velella.sh/ebb/tree-badge/)
```

The image is a static SVG file. No server computes it, and nothing reads your repository or lockfile. The site rebuilds it from the latest registry crawl, so the number and its date change with the data. The image host, or a proxy in front of it, sees the address of a badge that it serves. That address holds your package name.

## What the number counts

- **Package.** The newest release of your package on the data date, preferring a final release over a prerelease. It is not counted itself.
- **Tree.** Runtime dependencies, each requirement resolved to the highest published version that matches it on the data date. Optional and peer dependencies are left out. A release reached through several paths counts once. It is a projection from registry metadata, not an install: see [how far the two can be apart](tree-accuracy.md).
- **Old line.** A release line is one major version, or one minor version below 1.0. It is [old](spec/line-states.md) here when it had no release for a year **and** a higher stable line exists. This is not end of life.
- **Not counted as old.** A quiet line, which had no release for a year and no higher line, and a line that cannot be dated.

The [X-ray page](xray.md) shows the same tree and marks each old release.

## Every case

| Badge text | Meaning |
| --- | --- |
| `0 of 0 · date` | The package has no runtime dependencies. |
| `0 of 40 · date` | The whole tree is known and no release in it is on an old line. |
| `3 of 120 · date` | The whole tree is known and 3 releases are on old lines. |
| `at least 3 · date` | Some dependencies are unknown, for example a package outside the crawl. 3 known releases are on old lines; the unknown part could add more. |
| `unknown · date` | Some dependencies are unknown and no known release is on an old line, so no number would be true. |
| `unknown` | The general `/badges/tree/unknown.svg` image, with no package and no date. |

An unknown release is never counted as current. The badges cover the npm names of the [registry crawl](registry-crawl.md#cohort), the most downloaded packages. A package outside them has no image file, so its address returns "not found": use `/badges/tree/unknown.svg` if you want an image anyway.
