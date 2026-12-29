---
title: "Package maintenance classification"
description: "Classify recorded package-wide evidence as finished, abandoned or unknown."
layout: doc
permalink: /spec/package-maintenance/
---

`classifyPackageMaintenance(evidence, options?)` is available from `@velella/ebb` and its browser and edge entries. It evaluates observations for one package. Callers supply package-wide evidence with the observation's UTC day and an authoritative source URL, title and access day. Only observations that apply to the whole package are in scope.

| Observation kind                      | Qualifies for |
| ------------------------------------- | ------------- |
| `feature-complete-with-maintenance`   | `finished`   |
| `maintainer-ended-maintenance`       | `abandoned`  |
| `registry-abandoned`                | `abandoned`  |
| `repository-archived`                | Neither       |
| `publication-inactive`              | Neither       |

Record `feature-complete-with-maintenance` when the publisher describes the package as complete or deliberately feature-frozen and confirms continued maintenance such as bug, security or compatibility fixes. Record `maintainer-ended-maintenance` when the publisher explicitly says maintenance of this package has ended. A `registry-abandoned` observation is the [registry's explicit package abandonment marker](component-data.md#elf-component-05).

If the qualifying evidence supports exactly one classification, the function returns it. If both classifications are supported or neither has qualifying evidence, it returns `unknown`. Repository archival alone leaves open whether the published package is maintained elsewhere. A release gap, a superseded line or a generic deprecation notice leaves the classification unknown without qualifying package-wide evidence.

Give the function observations applicable to the snapshot being assessed. When an observation is explicitly withdrawn or superseded, update the caller's snapshot. A supplied `options.asOf` must be a valid UTC calendar day in `YYYY-MM-DD` form. The function ignores observations recorded after that day and observations without a valid day. With no reference day, it considers all valid dated observations supplied by the caller.

The classification is separate from lifecycle events, support dates and release-line activity. It reads no files and makes no network requests. See [the hand-labelled sample and its measured results](../signal-accuracy.md#finished-or-abandoned).
