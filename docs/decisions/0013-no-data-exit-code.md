---
title: "0013 — `no-data` exits 0"
description: "A component Ebb has no rules for reports no-data and does not fail a build."
layout: doc
permalink: /decisions/0013-no-data-exit-code/
---

Status: accepted

## Problem

Before this change `check` answered `ok` for a component Ebb has no rules for. It now answers `no-data`, and the CLI needs an exit code for that answer.

## Options

1. **Exit 0.** `no-data` ranks with `ok` under `--fail-on`.
2. **A distinct non-zero code.** A build can tell unknown components apart by exit code alone.

## Decision

**`no-data` exits 0** (option 1), in `check`, `check-all`, the GitHub Action and every output format. It ranks with `ok`, so every `--fail-on` threshold from `scheduled` upwards ignores it.

## Why

- Most components in a real lockfile have no lifecycle rule. A non-zero code would fail nearly every `check-all` run, including runs with the default `--fail-on deprecated`.
- Exit codes already mean: `0` nothing to act on, `1` a finding or operational failure, `2` bad input. A new code would be a second breaking change for every script that reads them.
- The answer stays visible: text prints `no-data`, never `ok`, and JSON carries `status: "no-data"` and `coverage: "none"`.

## Consequences

- A pipeline that must reject unknown components reads `status` or `summary.byStatus["no-data"]` from JSON.
- A `--fail-on no-data` threshold is not provided. It can be added later without changing this decision.
