---
title: "{title}"
description: "{summary}"
version: "{dataVersion}"
layout: record
agent:
  edit: false
record:
  summary: summary
  facts:
    - field: probe
      label: Runtime version
    - field: percentage
      label: Supported share
    - field: dataVersion
      label: Signed lifecycle data
    - field: asOf
      label: Evaluated on
---

The percentage includes unknowns in the denominator. Each row checks one package version against the runtime version above. Later patches can differ.

:field[table]

::link-card{href="/readiness/" title="All runtime lines and sample selection"}
