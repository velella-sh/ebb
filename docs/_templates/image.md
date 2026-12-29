---
# One shared card: a card per record made most of the build time.
social: false
image: /ebb/brand/social.png
title: "{title}"
description: "{summary}"
version: "{dataVersion}"
layout: record
agent:
  edit: false
record:
  summary: summary
  facts:
    - field: status
      label: Image verdict
    - field: runtime
      label: Runtime
    - field: runtimeEnd
      label: Runtime end of life
    - field: base
      label: Base OS
    - field: baseEnd
      label: Base OS support ends
    - field: dataVersion
      label: Signed lifecycle data
    - field: asOf
      label: Evaluated on
---

## Next supported tag in this selection

:field[successor]

## Sources

:field[evidence]

Tags can move. The base OS reflects the linked snapshot. Check the distribution’s architecture coverage before relying on extended support.

::link-card{href="/images/" title="Compare all selected tags"}
