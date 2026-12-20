---
title: Advisories after end of support
description: Compare release lines by the number of OSV advisories published after support ended with no documented fix on that line.
permalink: /unpatched-after-eol/
layout: list
list:
  collection: release-lines
  where:
    osvObservedAt: { exists: true }
  sort: unpatchedCount desc
  fields: [title, lifecycleDate, unpatchedCount, osvObservedAt]
  columns:
    - field: title
      label: Release line
    - field: lifecycleDate
      label: Support ended
    - field: unpatchedCount
      label: Advisories
    - field: osvObservedAt
      label: Checked
---

Open a release line for the advisory links and upgrade guidance. The weekly sample covers the Go standard library on lines with individual support deadlines. It uses the [Go Vulnerability Database](https://go.dev/security/vuln/database) through [OSV](https://osv.dev/).

Each distinct OSV ID counts once when its affected range overlaps the line, its UTC publication day falls strictly after the support deadline and no affected entry documents a fix on that line. A fix on another line leaves the ID in the count. Withdrawn records are excluded.

Zero means the query found no qualifying IDs. Missing lines have unknown coverage. A count describes a release line. Check the linked advisories for the specific versions and features your application uses.
