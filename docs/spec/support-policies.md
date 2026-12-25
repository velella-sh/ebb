---
title: Rolling support policies
description: How an official rolling support policy and publication dates date the end of a release line.
layout: doc
permalink: /spec/support-policies/
---

Some publishers state no end date per release line. They state a rule, and each new release moves it. A producer can derive the end of a line from such a rule and the publication day of each line's first stable release. The [shared vectors](https://github.com/velella-sh/ebb/blob/main/tests/conformance/support-policies/vectors.json) cover each shape.

## Shapes

| Shape | The line ends | Official example |
| --- | --- | --- |
| Latest N lines | on the day line `n + N` is first published | [Electron](https://github.com/electron/electron/blob/main/docs/tutorial/electron-timelines.md#version-support-policy): the latest three stable major versions |
| Window after successor | a fixed number of months after line `n + 1` is first published | [ESLint](https://eslint.org/version-support/): six months for the previous version |
| Window after release | a fixed number of months after line `n` is first published | [Rails](https://rubyonrails.org/maintenance): security fixes for two years after the first release in a series |

## Rules

- A month window keeps the day of month. A shorter target month ends on its last day.
- Lines are consecutive integers. A missing line in the sequence leaves every end that depends on it unstated.
- The policy sentence is checked on each run. A page that no longer states it yields no date.
- A policy that says a window is typical, approximate or subject to change is ambiguous and produces no date. [Angular](https://angular.dev/reference/releases) is one: releases are "typically supported for 24 months".
- A policy that names a season, a quarter or "until further notice" is ambiguous in the same way.
- Where a publisher also prints a date for the same line, that published date is the evidence and derivation is unnecessary.
