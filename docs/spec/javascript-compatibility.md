---
title: JavaScript compatibility
description: Additive offline contract for evaluating joint JavaScript framework and toolchain constraints.
layout: doc
permalink: /spec/javascript-compatibility/
---

The JavaScript compatibility profile evaluates the Node.js, TypeScript, RxJS and framework constraints that a JavaScript release documents as one joint tuple. It extends the [compatibility table format](https://velella.sh/ebb/formats/compat.v1/) without changing `ebb.compat.v1` tables or existing `supports()` and `requirementsOf()` positional calls. An `ebb.javascript-compatibility.v1` result validates against the [JSON Schema](https://velella.sh/ebb/schemas/javascript-compatibility.v1.schema.json).

## Units and fields

Dates are UTC calendar days in `YYYY-MM-DD` form. Versions and ranges use the ecosystem VERS scheme: Node.js constraints use `vers:semver/...` with the `pkg:generic/nodejs` runtime identity, and framework peers such as TypeScript and RxJS use `vers:npm/...` with their canonical npm Package URLs. Package identities are canonical, versionless Package URLs.

A query carries `subject`, `version`, one or more `runtimes` (`purl` and `version`), and the optional compatibility filters `evidence` (`all`, `documented` or `declared`), `scope`, `asOf` and `observedAt`. The result records the normalized query, a `status`, a human-readable `reason`, accepted and rejected row identities, and one candidate entry per applicable row with its source and per-constraint `matched`, `mismatched` or `missing` decision.

## Tuple identity and matching semantics

Each Angular release row is stored as one compatibility row whose `requires` array contains its Node.js, TypeScript and RxJS ranges. Multiple alternatives inside a constraint remain one disjoint VERS range. A release tuple is supported only when all queried runtimes match requirements on the same row. Two independently valid pairs from different incompatible rows therefore cannot combine into a valid triple; both rows stay rejected.

Documented evidence takes precedence over declared evidence when no evidence filter is requested. An explicit `evidence: "documented"` query ignores declared installation metadata. A runtime missing from a row is `missing`, never inferred from another row. Disjunctive ranges match any supported arm, prerelease toolchain versions stay `unknown` for documented evidence unless the row explicitly documents them, and optional or missing peer metadata is not constructed into a requirement.

## Unknowns and historical observations

`unknown` means no applicable row exists, required runtimes are absent, or documented evidence only covers stable versions. `not-supported` means applicable rows exist but at least one constraint on every row is mismatched. `unresolved` means equally authoritative rows disagree. Lifecycle rules, compatibility rows and historical observations remain separate inputs; secondary discovery sources never become promoted evidence.

## Example output

The bundled Angular and Next.js records are evaluated offline. Next.js documented minima and npm manifest declared minima remain separate evidence kinds and separate rows.

## Release verification

The `javascript-compatibility-7` acceptance key checks a clean packed candidate with `supports()` and `requirementsOf()` against the matching bundled data: an Angular tuple with Node.js, TypeScript and RxJS, the cross-row pair counterexample, Next.js documented and declared minima, a missing peer, and a prerelease. The same key runs during release verification against the published package and its matching signed data snapshot. A release record stores the CI run URL, commit, version, artifact digests and result; the published run is the final verification of the release output.

<!-- example: output javascript-compatibility.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.javascript-compatibility.v1",
  "query": {
    "subject": "pkg:npm/%40angular/core",
    "version": "20.2.5",
    "runtimes": [
      { "purl": "pkg:generic/nodejs", "version": "20.19.0" },
      { "purl": "pkg:npm/typescript", "version": "5.8.1" },
      { "purl": "pkg:npm/rxjs", "version": "7.8.1" }
    ],
    "evidence": "all",
    "scope": "runtime",
    "asOf": null,
    "observedAt": null
  },
  "status": "supported",
  "reason": "one row satisfies every requested constraint",
  "acceptedRowIds": ["angular-20.2"],
  "rejectedRowIds": ["angular-20.0"],
  "candidates": [
    {
      "rowId": "angular-20.2",
      "subject": "pkg:npm/%40angular/core",
      "subjectVers": "vers:npm/>=20.2.0|<20.4.0",
      "kind": "documented",
      "source": {
        "url": "https://angular.dev/reference/versions",
        "title": "Angular version compatibility",
        "accessedAt": "2026-12-22"
      },
      "status": "supported",
      "constraints": [
        { "purl": "pkg:generic/nodejs", "version": "20.19.0", "vers": "vers:semver/>=20.19.0|<21.0.0|>=22.12.0|<23.0.0|>=24.0.0|<25.0.0", "status": "matched" },
        { "purl": "pkg:npm/typescript", "version": "5.8.1", "vers": "vers:npm/>=5.8.0|<6.0.0", "status": "matched" },
        { "purl": "pkg:npm/rxjs", "version": "7.8.1", "vers": "vers:npm/>=6.5.3|<7.0.0|>=7.4.0|<8.0.0", "status": "matched" }
      ]
    }
  ]
}
```
