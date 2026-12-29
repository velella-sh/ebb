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
    - field: id
      label: Rule ID
    - field: purl
      label: Package URL
    - field: vers
      label: Affected versions (VERS)
    - field: deadline
      label: Lifecycle date
    - field: precision
      label: Date precision
    - field: announced
      label: Announced on
    - field: dataVersion
      label: Signed data version
    - field: apiUrl
      label: Rule JSON
      kind: url
    - field: observedAt
      label: Evidence observed on
      group: Provenance
    - field: reviewedAt
      label: Reviewed on
      group: Provenance
    - field: reviewDue
      label: Review due
      group: Provenance
    - field: checks
      label: Review checks
      kind: list
      group: Provenance
    - field: reviewers
      label: Reviewers
      kind: list
      group: Provenance
    - field: method
      label: Method
      group: Provenance
    - field: importer
      label: Importer
      group: Provenance
    - field: replacement
      label: Guidance
      group: Replacement
    - field: replacements
      label: Targets
      kind: list
      group: Replacement
    - field: requires
      label: Runtime requirements
      kind: list
      group: Replacement
---

## Evidence

:evidence[status]

:::if{field=runtimeStatus}
## Latest release runtime support

:evidence[runtimeStatus]
:::

:::if{field=unmaintained}
## Maintenance evidence

:evidence[unmaintained]
:::
