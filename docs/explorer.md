---
title: Lifecycle Explorer
description: Look up a package and its lifecycle rules in Ebb's signed data.
layout: doc
permalink: /explorer/
tool:
  module: _data/site-records/explorer.js
  data: [_data/site-records/explorer.json]
---

:::tool-island{title="Find lifecycle rules" fallback="Browse the product directory." href="/ebb/products/"}
Enter a Package URL such as `pkg:npm/request`. To find rules for a specific version, use `pkg:npm/request@2.88.2` or `pkg:npm/request 2.88.2`. Each result links to the rule and its source. A lookup without matches does not establish that a version is supported.
:::

To see when a whole list of packages ends or goes quiet, use the [time slider](/ebb/time-slider/).
