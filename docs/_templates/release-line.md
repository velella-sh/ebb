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
  status: status
  facts:
    - field: purl
      label: Package URL
    - field: line
      label: Release line
    - field: vers
      label: Version range
    - field: dataVersion
      label: Signed data version
    - field: precision
      label: Date precision
    - field: standardSupport
      label: Standard support ends
    - field: extendedSupport
      label: Extended support ends
    - field: replacement
      label: Replacement
---

:::if{field=deadline}
## Support deadline

:field[deadline]. :evidence[deadline]
:::

:::if{field=ruleId}
## Lifecycle evidence

:evidence[ruleId]
:::

:::if{field=osvObservedAt}
## Advisories after end of support

**:field[unpatchedCount]** advisories published after support ended have no documented fix on this line. Source: :field[osvSource], checked on :field[osvObservedAt].

:evidence[unpatchedCount]

[Compare measured lines and review coverage](/unpatched-after-eol/)
:::
