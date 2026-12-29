---
# One shared card: a card per record made most of the build time.
social: false
image: /ebb/brand/social.png
title: "{title}"
description: "{purl} · {summary}"
version: "{dataVersion}"
layout: record
agent:
  edit: false
record:
  summary: summary
  facts:
    - field: purl
      label: Package URL
    - field: asOf
      label: Evaluated on
    - field: dataVersion
      label: Signed data version
---

## Compare release lines

:field[table]

Only lines with a recorded end date after the evaluation day appear here. Ebb recommends a line only when its end date is more than 180 days away. A missing LTS designation means Ebb has no vendor confirmation.

:::if{field=coverage}
:field[coverage]
:::

## Check with the same data version

:field[command]

::link-card{href="/pick-version/" title="How Ebb chooses a release line"}
