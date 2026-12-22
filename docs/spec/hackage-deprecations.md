---
layout: default
title: Hackage deprecations
permalink: /spec/hackage-deprecations/
---

# Hackage deprecations

`check()` answers for `pkg:hackage/<name>`. Package names are case-sensitive and may contain hyphens. The rules cover a fixed cohort of packages.

- A package Hackage marks as deprecated has one `deprecated` rule that applies to every version.
- One declared successor is the `replacement`. Several successors are listed as alternatives in `replacements`, and none is picked. No declared successor is recorded as `noSuccessor`.
- A successor that Hackage does not publish, that is itself deprecated, or that differs from the package only in spelling is not named.
- A non-preferred version is a claim about versions only. It does not deprecate the package and creates no rule.

Versions order as Haskell number lists, so `1.0` comes before `1.0.0`. The sources are the [deprecation list](https://hackage.haskell.org/packages/deprecated.json) and the per-package preferred versions of the [Hackage API](https://hackage.haskell.org/api). [Coverage](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/hackage-deprecations.json) lists verified and unresolved keys.
