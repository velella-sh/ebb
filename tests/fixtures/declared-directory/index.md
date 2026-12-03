---
title: Projects with lifecycle declarations
permalink: /declared/
layout: list
list:
  collection: declarations
  where:
    validation: valid
    source: { exists: true }
    badge: { exists: true }
  sort: component
  fields: [component, source, badge, dataVersion]
  columns:
    - field: component
      label: Project
    - field: source
      label: Upstream declaration
      kind: url
    - field: badge
      label: Lifecycle badge
      kind: url
    - field: dataVersion
      label: Data version
---

Projects in this directory have published a lifecycle declaration that Ebb has validated.
