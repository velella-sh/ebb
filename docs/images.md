---
title: Docker Official Image tags
description: Compare Python and Node.js image verdicts, runtime end dates and base distribution support.
permalink: /images/
layout: list
list:
  collection: images
  sort: title
  fields: [title, status, runtimeEnd, base, baseEnd]
  columns:
    - field: title
      label: Image tag
    - field: status
      label: Image verdict
    - field: runtimeEnd
      label: Runtime EOL
    - field: base
      label: Base OS
    - field: baseEnd
      label: OS support ends
---

Choose a tag to see its sources and the next supported line in this selection. The image verdict comes from checking the literal tag. An **ok** verdict means no image rule matched. Check both support dates before choosing a base.

## Selection and limits

We prioritize short release-line tags used in Dockerfiles. The [December 5 official image snapshot](https://github.com/docker-library/official-images/tree/56f2a55d11088aa87768b9ff77a934584f5bcefd/library) gives one [known base distribution](/image-variants/) for three numeric Node.js majors and three Python minor lines. We exclude patch pins, variants and floating aliases such as latest. This is a curated sample without per-tag pull counts.

The limit is six tag pages plus this directory. Keep the collection under 1 MiB of generated pages and share images and one minute of standalone build time within the 75-minute Pages job. Recheck both limits before expanding the selection.
