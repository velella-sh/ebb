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

An **old** line had no release for a year and has a higher stable line. A **quiet** line had no release for a year and no higher line, and is counted apart. Neither is end of life, and the page recommends no upgrade.

The tree is a projection from registry metadata: the highest version that matches each requirement on the data date, runtime dependencies only. It is not a lockfile, and [the measured difference](tree-accuracy.md) from real installs says how far apart the two can be. It covers the most downloaded npm packages.
:::
