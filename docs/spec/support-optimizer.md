---
title: Support optimizer
description: Additive offline contract for ranking compatible version tuples by guaranteed shared support.
layout: doc
permalink: /spec/support-optimizer/
---

The support-optimizer profile ranks compatible version tuples from an explicit published-version domain by guaranteed continuous documented support and identifies the limiting component. It is additive: existing `supportedVersions()`, compatibility tables, `supports()`, `requirementsOf()`, lifecycle consequences and readers keep their prior payloads. An `ebb.support-optimizer.v1` document validates against the [JSON Schema](https://velella.sh/ebb/schemas/support-optimizer.v1.schema.json) and is produced by `optimizeSupport()` from `@velella/ebb`.

## Units and fields

Dates are UTC calendar days written `YYYY-MM-DD`. Versions and ranges use each component's VERS scheme and comparator. Component identities are canonical versionless Package URLs. Guaranteed support is counted in whole UTC days.

`optimizeSupport(options)` is offline and returns one `ebb.support-optimizer.v1` document. `options` carries:

| Field | Meaning |
| --- | --- |
| `components` | Required non-empty supplied search domain. Each component has a canonical versionless `purl`, an array of evidenced published `versions`, optional exact `pin`, allowed `vers`, baseline `current` used for the change-count tie breaker, optional explicit `windows` keyed by version and optional `lts` versions designated long-term support by a cited vendor source. |
| `minDays` | Required non-negative integer minimum guaranteed continuous support days for `best`. |
| `asOf` | Evaluation UTC day. When omitted, today's UTC day is read once and recorded in `query.asOf`. |
| `ltsOnly` | When true, only vendor-designated LTS candidates are admitted. Defaults to false. |
| `maxStates` | Positive integer state budget. Defaults to 10000. |
| `rules` | Optional custom lifecycle rules for fixed-input evaluation instead of active data. |
| `tables` | Optional compatibility tables instead of the bundled tables. |
| `evidence` | Compatibility evidence filter: `all`, `documented` or `declared`. Defaults to `all` with documented precedence. |
| `scope` | Compatibility assertion scope. Defaults to `runtime`; `*` includes every scope. |
| `observedAt` | Optional observation cutoff UTC day; when omitted no observation cutoff is applied and `query.observedAt` is `null`. |

The result records `schemaVersion: "ebb.support-optimizer.v1"`, the normalized `query`, `status` (`feasible`, `infeasible` or `unknown`), a human-readable `reason`, boolean `complete`, `best` (the highest-ranked tuple meeting `minDays`, or `null`), `ranked`, `unknown`, `conflicts` and `visitedStates`.

Each ranked tuple has `rank`, canonical `identity` (sorted `purl@version` selections joined with commas), `versions`, `guaranteedDays`, the continuous half-open joint `window` (`start` inclusive, `end` exclusive) containing `asOf`, `limitingComponent` (`purl`, `version` and exclusive `end`), `ltsCount` and `changeCount`. `changeCount` counts components whose selected version differs from the supplied `current` version. The limiting component is the component whose documented support ends at the joint window end; equal ends break by canonical PURL.

## Candidate normalization

Allowed VERS ranges are expanded over the supplied evidenced `versions`. A `pin` retains its exact version even when it falls outside `vers`; a pin absent from `versions` is retained as unknown with reason `pin-not-published`. Versions outside `vers` are retained as unknown with reason `outside-vers`. A version the component scheme cannot parse is retained with reason `invalid-version`. With `ltsOnly`, non-designated versions are retained with reason `lts-filtered`.

Evaluation-day filters exclude versions whose documented support has ended (`support-ended`), begins after `asOf` (`not-yet-supported`), or does not cover `asOf` at all (`no-active-window`). Lifecycle release lines whose evidence was observed after `asOf` are invisible. Explicit `windows` bounds are inclusive UTC calendar days; `{from, to}` normalizes to the half-open interval `[from, to + 1 day)`. Omitting `to` or setting it to `null` is an unknown end: it never grants unlimited support, and the candidate is recorded as `unknown-end-date`.

Without explicit `windows`, release lines come from `supportedVersions(purl, { rules, asOf })`. The line's `releaseDate` is its first supported day and its `endDate` is its exclusive boundary, matching `supportedVersions()` where the deadline day is already ended. An absent `releaseDate` clamps the start to `asOf` for future overlap counting. An absent `endDate` is `unknown-end-date`; a missing covering line is `unknown-release-line`; a missing window is `no-support-window`. When both a wildcard `*` line and a numbered line cover a version, the numbered line takes precedence and `*` applies only when no numbered line matches.

## Support windows

Union windows for each candidate are merged when overlapping or adjacent. Joint support is the intersection of every selected component's windows, computed by the latest start and earliest end. When the intersection is non-contiguous, only the continuous joint segment containing `asOf` counts; later disconnected segments do not extend the guarantee. `guaranteedDays` is the number of whole UTC days from `asOf` to the exclusive end of that segment. No undefined window contributes unlimited support.

## Compatibility and pruning

Active compatibility rows are filtered by scope, evidence kind, effective dates (`effectiveFrom`, `effectiveTo`, `effectiveAt` on `asOf`), observation cutoff, withdrawal and same-lineage supersession (cross-lineage supersession is rejected). Documented rows take precedence over declared rows for a subject version when no explicit evidence filter requests otherwise.

Inside one row, every requirement entry is jointly required (AND), and multiple entries for the same PURL are all required. Between covering rows for a subject version, any satisfied row alternative suffices (OR). Requirements name canonical versionless PURLs and match selected counterpart versions with VERS containment.

Candidate pruning runs to a fixed point over the supplied domain: a candidate survives only while some covering row alternative has an admissible counterpart for every requirement. Pruning removes only versions with no admissible counterpart, so it never discards a valid optimal tuple. Missing and contradictory evidence stay distinct: a subject package known to the tables with no active covering row records `missing-row`; a row naming a PURL absent from the supplied components records `missing-counterpart`; covering rows whose ranges admit no remaining counterpart record `contradictory-row`. Excluded candidates retain their reasons in `unknown` (`no-admissible-counterpart` for compatibility pruning), and conflicts appear in `conflicts` with the related PURL. Complete tuples are validated after pruning against the same AND/OR row rules.

## Ranking, bounds and completeness

Search visits the smallest remaining domain first, breaking domain-size ties by canonical PURL. Partial states are bounded by `maxStates`; the number visited is reported in `visitedStates`. Exhausting the budget stops the search and returns `complete: false` while retaining tuples found so far. Tuples sort by `guaranteedDays` descending, then LTS preference (`ltsCount` descending), then `changeCount` ascending, then canonical `identity` ascending. `best` is the first tuple whose `guaranteedDays` is at least `minDays`; otherwise `best` is `null`.

`status` is `feasible` when `best` exists, `infeasible` when the complete search finds no tuple meeting `minDays`, and `unknown` when an incomplete search finds none. `complete` is true only when the state budget was not exhausted and no evidence gap occurred (`unknown-release-line`, `unknown-end-date`, `no-support-window`, `missing-row` or `missing-counterpart`). Incomplete evidence or an exhausted budget therefore precludes a guarantee of optimality. The search covers only the supplied domain; it does not invent versions, requirements or dates, and query code never uses the network.

## Example output

<!-- example: output support-optimizer.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.support-optimizer.v1",
  "query": {
    "asOf": "2026-12-22",
    "minDays": 730,
    "ltsOnly": false,
    "maxStates": 10000,
    "evidence": "documented",
    "scope": "runtime",
    "observedAt": null,
    "components": [
      {
        "purl": "pkg:pypi/django",
        "versions": [
          "5.2.7",
          "5.2.8",
          "6.0.0"
        ],
        "pin": null,
        "vers": null,
        "current": null
      },
      {
        "purl": "pkg:generic/python",
        "versions": [
          "3.12",
          "3.14"
        ],
        "pin": null,
        "vers": null,
        "current": null
      }
    ]
  },
  "status": "feasible",
  "reason": "Best tuple guarantees 812 continuous support days from 2026-12-22, but evidence gaps preclude an optimality guarantee.",
  "complete": false,
  "best": {
    "rank": 1,
    "identity": "pkg:generic/python@3.12,pkg:pypi/django@5.2.8",
    "versions": [
      {
        "purl": "pkg:generic/python",
        "version": "3.12"
      },
      {
        "purl": "pkg:pypi/django",
        "version": "5.2.8"
      }
    ],
    "guaranteedDays": 812,
    "window": {
      "start": "2025-04-02",
      "end": "2029-03-13"
    },
    "limitingComponent": {
      "purl": "pkg:pypi/django",
      "version": "5.2.8",
      "end": "2029-03-13"
    },
    "ltsCount": 1,
    "changeCount": 0
  },
  "ranked": [
    {
      "rank": 1,
      "identity": "pkg:generic/python@3.12,pkg:pypi/django@5.2.8",
      "versions": [
        {
          "purl": "pkg:generic/python",
          "version": "3.12"
        },
        {
          "purl": "pkg:pypi/django",
          "version": "5.2.8"
        }
      ],
      "guaranteedDays": 812,
      "window": {
        "start": "2025-04-02",
        "end": "2029-03-13"
      },
      "limitingComponent": {
        "purl": "pkg:pypi/django",
        "version": "5.2.8",
        "end": "2029-03-13"
      },
      "ltsCount": 1,
      "changeCount": 0
    },
    {
      "rank": 2,
      "identity": "pkg:generic/python@3.14,pkg:pypi/django@5.2.8",
      "versions": [
        {
          "purl": "pkg:generic/python",
          "version": "3.14"
        },
        {
          "purl": "pkg:pypi/django",
          "version": "5.2.8"
        }
      ],
      "guaranteedDays": 812,
      "window": {
        "start": "2025-10-07",
        "end": "2029-03-13"
      },
      "limitingComponent": {
        "purl": "pkg:pypi/django",
        "version": "5.2.8",
        "end": "2029-03-13"
      },
      "ltsCount": 0,
      "changeCount": 0
    },
    {
      "rank": 3,
      "identity": "pkg:generic/python@3.12,pkg:pypi/django@5.2.7",
      "versions": [
        {
          "purl": "pkg:generic/python",
          "version": "3.12"
        },
        {
          "purl": "pkg:pypi/django",
          "version": "5.2.7"
        }
      ],
      "guaranteedDays": 729,
      "window": {
        "start": "2025-04-02",
        "end": "2028-12-20"
      },
      "limitingComponent": {
        "purl": "pkg:pypi/django",
        "version": "5.2.7",
        "end": "2028-12-20"
      },
      "ltsCount": 1,
      "changeCount": 0
    }
  ],
  "unknown": [
    {
      "purl": "pkg:pypi/django",
      "version": "6.0.0",
      "reason": "unknown-end-date",
      "detail": "A documented support window for pkg:pypi/django@6.0.0 has no known end day."
    }
  ],
  "conflicts": [],
  "visitedStates": 7
}

```

## Release verification

The `support-optimizer-8` acceptance key checks the clean packed candidate with `optimizeSupport()` against bundled compatibility data and matching windows: an 812-day feasible tuple, a 729-day tuple rejected by a 730-day minimum, an unknown end date marked uncertain and an exhausted budget marked incomplete. The same key runs during release verification against the published package and its matching signed data snapshot. A release record stores the CI run URL, commit, version, artifact digests and result; the published run is the final verification of the release output.
