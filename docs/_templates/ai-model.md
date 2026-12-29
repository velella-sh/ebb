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
    - field: model
      label: Model ID
    - field: provider
      label: Provider
    - field: region
      label: Region
    - field: announced
      label: Deprecation announced
    - field: retirement
      label: Shutdown
    - field: countdown
      label: Time to shutdown
    - field: asOf
      label: Countdown as of (UTC)
    - field: successors
      label: Suggested successors
    - field: packageVersion
      label: Model data from Ebb package
    - field: dataVersion
      label: Site data version
    - field: ruleId
      label: Rule ID
---

[All models and provider feeds](/ai-models/)

## Provider notice

:evidence[status]
