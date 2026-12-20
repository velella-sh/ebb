---
title: Runtime readiness
description: Compare package support for Python, Node.js, Java, .NET, PHP and Ruby release lines.
permalink: /readiness/
layout: list
list:
  collection: readiness
  sort: title
  fields: [title, percentage, supported, unsupported, unknown]
  columns:
    - field: title
      label: Runtime line
    - field: percentage
      label: Ready
    - field: supported
      label: Supported
    - field: unsupported
      label: Excluded
    - field: unknown
      label: Unknown
---

Each percentage counts packages whose recorded requirements admit the first version of the line, divided by **all packages in the sample**, including unknowns. A later patch can have different support. Results describe the sample, not the entire ecosystem.

Each ecosystem uses a fixed selection of popular frameworks and libraries at the versions shown. Node.js and Python also include the ten highest-ranked packages from the [December 5, 2026 snapshots](https://github.com/velella-sh/ebb/tree/main/metrics/top-packages). Each package counts once. The PyPI ranking does not specify versions, so those entries remain unknown unless the selection also pins a version.

[Documented support takes precedence over registry declarations](/runtime-support/). A declaration describes installation requirements. Missing versions and missing ranges are unknown. An exclusion applies only to the version shown.
