---
title: Dependency X-ray
description: Type an npm package name and see its dependency tree with old release lines marked.
layout: doc
permalink: /xray/
tool:
  module: _data/site-records/xray.js
  data: [_data/site-records/xray.bin]
---

:::tool-island{title="X-ray a package" fallback="Run ebb check-all on your project." href="/ebb/check-all/" privateInputs="true" urlLabel="npm package name"}
Type an npm package name, such as `react-scripts`. No file is needed. Your browser does all the work: the name is not sent anywhere.

The result shows the dependency tree of the newest release and the share of it on old lines, with the date of the registry data. Open a branch to see what it brings in. The table below the tree lists every release once, with its shallowest depth.

When the data holds earlier years, a month slider shows how the tree aged. It works from the keyboard. The package's tree is resolved as of 1 January of each of the last five years and on the data date, so the state of a release changes only at those points. **Not in the tree** means the tree of that date did not hold this release. The drawn tree is the newest one; the table and counts follow the slider. The oldest years are left out if the data would be too large.

An **old** line had no release for a year and has a higher stable line. A **quiet** line had no release for a year and no higher line, and is counted apart. Neither is end of life, and the page recommends no upgrade.

The tree is a projection from registry metadata: the highest version that matches each requirement on the data date, runtime dependencies only. It is not a lockfile, and [the measured difference](tree-accuracy.md) from real installs says how far apart the two can be. It covers the most downloaded npm packages.

The same data gives each of those packages a [README badge](tree-badge.md).
:::
