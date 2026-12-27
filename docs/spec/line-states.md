---
title: Release line states
description: When a release line is active, quiet or superseded.
layout: doc
permalink: /spec/line-states/
---

A release line state says whether a line still releases. [Measured accuracy](../signal-accuracy.md) says where it disagrees with official end dates. It is an observation beside the lifecycle status and never changes it: a quiet or superseded line is not end of life. The [shared vectors](https://github.com/velella-sh/ebb/blob/main/tests/conformance/line-states/vectors.json) cover each boundary.

## Terms

- A release line is one major version, or one minor version below 1.0.
- The line date is the UTC day of the newest dated release in the line. Prereleases count. Yanked releases do not.
- The observation day is the day the state is derived.
- A release is recent when its day is after the same calendar day one year before the observation day.

## States

| State | Definition |
| --- | --- |
| `active` | The line date is recent. |
| `superseded` | The line date is not recent, and a higher line has a stable release. |
| `quiet` | The line date is not recent, and no higher line has a stable release. |

- A release exactly one year old is not recent.
- An active line stays `active` when a higher line exists.
- A new release makes a quiet or superseded line `active` again at the next derivation.
- A line with no dated release has no state. A line with an undated release has no state unless its line date is recent.

## Reporting

A state carries the line date, the registry page of that release and the observation day. A reader asked about a day before the observation day reports no state.
