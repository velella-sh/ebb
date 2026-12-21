---
title: Evidence resolution
description: Additive offline contract for explaining compatible runtime evidence decisions.
layout: doc
permalink: /spec/evidence-resolution/
---

The evidence-resolution profile explains which compatibility evidence supports a decision, which evidence was rejected and which questions remain unresolved. It extends the [compatibility table format](https://velella.sh/ebb/formats/compat.v1/) without changing the existing `ebb.compat.v1` payload. An `ebb.evidence-resolution.v1` document validates against the [JSON Schema](https://velella.sh/ebb/api/v1/schemas/evidence-resolution.v1.schema.json).

## Units and fields

Dates are UTC calendar days in `YYYY-MM-DD` form. Versions and ranges use the ecosystem's VERS scheme and comparator; a generic runtime such as Python uses the PEP 440 comparator and an npm runtime uses semver. Subject and runtime identities are canonical, versionless Package URLs.

Every document has `schemaVersion: "ebb.evidence-resolution.v1"`, the resolved `query`, a `status`, a human-readable `reason`, source identifiers and the decision lists `accepted`, `rejected` and `unresolved`.

A query carries `subject`, `version`, `runtime`, `runtimeVersion`, the selected `evidence` filter (`all`, `documented` or `declared`), `scope` (default `runtime`), and optional historical cutoffs `asOf` and `observedAt`. A claim carries its own `id`, grouping `group`, `sourceId`, `sourceLineage`, `kind`, subject and runtime ranges, `observedAt`, effective bounds `effectiveFrom`/`effectiveTo`/`effectiveAt`, optional `revision`/`supersedes`, the boolean `supports` decision and a disposition with a reason.

Observation time and effective time are separate. The observation day records when a source was accessed or archived; optional effective bounds record when the claim applies to the queried version. A historical query omits rows observed after `observedAt` and rows whose effective interval excludes `asOf`. The default query uses no cutoffs and keeps the legacy compatibility answer unchanged.

## Claims, revisions and conflicts

Claims are grouped by canonical subject, version range, assertion kind, scope and runtime requirement. A revision supersedes an earlier claim only within the same source lineage (`source.lineage`, falling back to `source.id` or the source URL). The superseded claim remains in `rejected` with disposition `superseded`. A supersession that crosses source lineages is rejected rather than silently winning. Withdrawn rows are rejected with disposition `withdrawn`.

Applicable primary evidence is ordered per kind. Within an evidence kind, the most specific subject range is preferred; lower-specificity claims are retained in `rejected` with a reason. Documented and declared evidence are distinct assertion kinds: declaration metadata describes installation requirements and does not establish official runtime support. When no explicit kind filter is requested, documented evidence takes precedence over declared evidence and the displaced declared sources remain in `rejected`. Equally authoritative primary claims that disagree produce status `unresolved`, list both sides in `unresolved`, and preserve `supporting` and `opposing` source identifiers. An unresolved tie is never collapsed into a supported or not-supported answer.

## Documented support and installability

The explicit documented query filters out declared rows before comparing versions. It compares stable runtime versions only; a prerelease runtime remains `unknown` because stable documentation does not establish support for it. A loose registry lower bound such as `>=3.10` without an upper bound is installability metadata, not documented future support.

For Django on Python 3.14 the bundled evidence distinguishes the `5.2.8` documentation boundary (`vers:pypi/>=5.2.8|<5.3`) from older releases such as `5.2.7` whose documented row stops below Python 3.14. The legacy query keeps its existing answer, while `documentedSupport` and `firstSupporting(..., { evidence: "documented" })` use the documented boundary. A documented query that finds no applicable documented evidence is `unknown` with an explicit installability-only reason.

## Unknowns, replay and measurement

`unknown` means no applicable evidence answers the query, the evidence was filtered by kind or scope, a prerelease is outside stable documented support, or only installability metadata exists. `unresolved` means applicable equally authoritative claims conflict. Both statuses retain the queried fields and rejected evidence so the gap is inspectable.

Replay resolves archived observations in ascending observation-day order against the historical snapshot. Reordering input tables or rows produces the same resolution because claims are sorted deterministically by source lineage, claim identity and group. Withdrawing a claim invalidates affected decisions and retains the withdrawal in the history.

`resolveEvidence`, `replayEvidence`, `documentedSupport` and the compatibility reader methods are offline and read only supplied or bundled public tables. `tools/precision/report.ts` measures confirmations, disagreements and unverified cases per source on a fixed sample before and after resolution so the behavior is reproducible from fixed inputs.

## Example output

<!-- example: output evidence-resolution.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.evidence-resolution.v1",
  "query": {
    "subject": "pkg:pypi/django",
    "version": "5.2.8",
    "runtime": "pkg:generic/python",
    "runtimeVersion": "3.14",
    "evidence": "documented",
    "scope": "runtime",
    "asOf": null,
    "observedAt": null
  },
  "status": "supported",
  "reason": "documented evidence supports the runtime",
  "sourceIds": ["source-67dd1c01"],
  "supporting": ["source-67dd1c01"],
  "opposing": [],
  "accepted": [
    {
      "id": "source-67dd1c01:c5207c79",
      "group": "pkg:pypi/django|vers:pypi/>=5.2.8|<5.3|documented|runtime|pkg:generic/python=vers:pypi/>=3.10|<3.15",
      "sourceId": "source-67dd1c01",
      "sourceLineage": "https://docs.djangoproject.com/en/6.1/faq/install/#what-python-version-can-i-use-with-django",
      "kind": "documented",
      "subject": "pkg:pypi/django",
      "subjectVers": "vers:pypi/>=5.2.8|<5.3",
      "scope": "runtime",
      "runtime": "pkg:generic/python",
      "runtimeVers": "vers:pypi/>=3.10|<3.15",
      "observedAt": "2026-11-28",
      "effectiveFrom": null,
      "effectiveTo": null,
      "revision": null,
      "supersedes": null,
      "supports": true,
      "disposition": "accepted",
      "reason": "documented evidence supports the runtime on the queried version"
    }
  ],
  "rejected": [],
  "unresolved": []
}
```

## Release verification

The `evidence-resolution-9` acceptance key checks the clean packed candidate with `check()` and `firstSupporting()`, including the Django Python 3.14 `5.2.8` boundary and the stable legacy query. The same key runs during release verification against the published package and its matching signed data snapshot. A release record stores the CI run URL, commit, version, artifact digests and result; the published run is the final verification of the release output.
