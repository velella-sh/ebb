---
title: Decision diff
description: Additive offline contract explaining whether elapsed time or revised evidence changed a verdict.
layout: doc
permalink: /spec/decision-diff/
---

`decisionDiff()` from `@velella/ebb`, `ebb decision-diff` and the MCP tool `decision_diff` evaluate one version on two days against two snapshots. All three return one `ebb.decision-diff.v1` document that validates against the [JSON Schema](https://velella.sh/ebb/schemas/decision-diff.v1.schema.json). The contract is additive: [`diff()`](https://github.com/velella-sh/ebb/blob/main/src/diff.ts) and existing readers are unchanged. The query is offline.

## Input

| Field | CLI | Meaning |
| --- | --- | --- |
| `purl`, `version` | positionals | Exact component version. |
| `from`, `to` | `--from`, `--to` | Two UTC days (YYYY-MM-DD). |
| `snapshots.from`, `snapshots.to` | `--from-data`, `--to-data` | `bundled`, a cached data version (signature verified), or an `ebb.registry.v2` JSON file. The library also accepts such a document. |
| `context` | PURL qualifiers | Support context, resolved against each snapshot's own claims. |
| `cacheDirectory` | `EBB_DATA_DIR` | Where cached data versions live. |

A missing or unverifiable snapshot is an error. Current data is never substituted. A file or document is reported as `caller-supplied`, not verified. The engine version is the same for all four evaluations.

## Evaluations

`evaluations` holds `fromDateFromData`, `toDateFromData`, `fromDateToData` and `toDateToData`: the first word picks the day, the second the snapshot. Each records `coverage`, `outcome`, `deadline`, `precision` (`day` or `month`), `ruleIds`, `sources` and, with a context, `layers`. The snapshot is the evidence cutoff: its rules apply on both days whatever their observation date.

The decision is `outcome`, `deadline`, `precision` and `layers`. Rule ids and sources are evidence, so a rename or a new link alone changes nothing.

## Effects

| `effect` | Meaning |
| --- | --- |
| `time-only` | The decision differs between the days under a snapshot, not between snapshots. |
| `data-only` | It differs between snapshots on a day, not between days. |
| `combined` | Both. |
| `unchanged` | All four decisions match. |
| `indeterminate` | A snapshot holds no rule for the component, so no cause is named. |

`interaction` is true when one factor matters only at one setting of the other. `reasons` lists `time-changes-decision`, `data-changes-decision`, `interaction`, `endpoints-agree` (the first and last evaluations match although something changed between), `evidence-added`, `evidence-removed`, `evidence-revised-only` and `missing-coverage`. `ruleChanges` holds the field differences of the relevant rules, from the first snapshot to the second. A decision change is never attributed to the vendor or to software changes.

## Postponed deadline

A deadline moves from June 30 to September 30, evaluated on June 1 and July 1:

| Snapshot | June 1 | July 1 |
| --- | --- | --- |
| Old, June 30 | `scheduled` | `end-of-life` |
| New, September 30 | `scheduled` | `scheduled` |

The effect is `combined` with `interaction: true`: the extension cancels the effect of crossing the old deadline. The vectors are under `tests/conformance/decision-diff/`.

```bash
ebb decision-diff pkg:npm/request 2.88.2 --from 2026-06-01 --to 2026-07-01 --from-data bundled --to-data bundled
```

## Lost source

If the second snapshot no longer holds any rule for the component, its evaluations report `coverage: "none"` and `outcome: "unknown"`, the effect is `indeterminate` and `reasons` includes `missing-coverage` and `evidence-removed`.
