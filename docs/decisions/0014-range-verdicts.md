---
title: "0014 — A declared version range gets its own verdict"
description: "checkRange() judges a VERS range and answers affected, partly-affected, unaffected or no-data."
layout: doc
permalink: /decisions/0014-range-verdicts/
---

Status: accepted

## Problem

`check()` judges one exact version. A manifest declares a range, so a consumer has to pick a version or compare the range with each rule itself. `check()` lacks three things for this: range intersection, the union of several rules, and an answer that separates a partial match from a full one.

## Range cases

| Ecosystem | Declared | VERS input |
| --- | --- | --- |
| npm | `^1.2.3` | `vers:npm/>=1.2.3\|<2.0.0` |
| npm | `1.x \|\| 3.x` | `vers:npm/>=1.0.0\|<2.0.0\|>=3.0.0\|<4.0.0` |
| PEP 440 | `~=1.4` | `vers:pypi/>=1.4\|<2` |
| Maven | `[1.0,2.0)` | `vers:maven/>=1.0\|<2.0` |

## Decision

`checkRange(purlOrName, range, options?)` takes a VERS range. It returns `status` and the matching rules, each with `overlap: "full"` or `"partial"`.

| Status | Meaning |
| --- | --- |
| `affected` | The matching rules together cover every version in the range. |
| `partly-affected` | They cover some versions and not others. |
| `unaffected` | The component has rules and none covers a version in the range. |
| `no-data` | The component has no rule, or a rule orders versions differently from the range. It exits 0, as in [0013](0013-no-data-exit-code.md). |

The CLI and the MCP `check` tool take the same range where they take a version. `asOf` only sets the countdown, as in `check()`.

## Alternatives rejected

- **A new meaning for `check()`.** Its statuses are lifecycle events. A range needs a different set, so existing callers would have to handle new values.
- **Native range syntax.** Each ecosystem needs its own parser and pre-release policy. Callers translate to VERS. A translator can be added later without changing the result.

## Consequences

- The comparison follows VERS ordering. It does not apply a package manager's pre-release exclusions.
- A gap between two bounds counts as versions even if none can exist there. The answer can then be `partly-affected` where `affected` would also hold, never the reverse.
