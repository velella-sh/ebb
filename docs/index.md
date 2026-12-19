---
title: Ebb, the open almanac of software end-of-life
description: Ebb is an open dataset of software lifecycle rules, with a small TypeScript library for reading it.
layout: home
home:
  style: showpiece
hero:
  title: Nothing ships forever. Everything ebbs.
  lead: The open almanac of software end-of-life. Ebb tells you what is deprecated, unsupported, or removed, and what to move to.
actions:
  - label: Quickstart
    url: /quickstart/
    primary: true
features:
  - title: Three ways in
    description: Use Ebb as a zero-dependency TypeScript library, an offline CLI, or a guardrail for AI agents.
    icon: terminal
    url: /quickstart/
  - title: Static API and calendar
    description: Query lifecycle data over static JSON endpoints, or subscribe to release deadlines in your calendar.
    icon: file
    url: /static-api/
  - title: Trust and verification
    description: Every rule cites an authoritative source, and every data bundle is signed and checked.
    icon: check
    url: /verify/
---

{{numbers.summary}}

## The Ebb Lifecycle Format

The [Lifecycle Format](https://velella.sh/ebb/spec/) describes how to publish evidence-backed lifecycle events for a software component and its affected versions. Maintainers can publish their own support dates with a [lifecycle declaration](https://velella.sh/ebb/lifecycle-file/). Implementers can run the [conformance suite](https://velella.sh/ebb/conformance/) or use the existing readers for [TypeScript](https://velella.sh/ebb/quickstart/), [Python](https://velella.sh/ebb/python/) and [Go](https://velella.sh/ebb/go/).
