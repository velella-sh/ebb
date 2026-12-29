---
# One shared card: a card per record made most of the build time.
social: false
image: /ebb/brand/social.png
title: "{title} lifecycle deadlines"
description: "{summary}"
version: "{dataVersion}"
layout: record
agent:
  edit: false
record:
  facts:
    - field: dataVersion
      label: Signed data version
    - field: count
      label: Scheduled deadlines
      kind: number
---

::link-card{href="/upcoming/#deadlines-by-month" title="All deadline months"}

## Deadlines

:field[agenda]

:::if{field=count}
## Sources

:evidence[agenda]
:::
