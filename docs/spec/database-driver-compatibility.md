---
title: Database driver compatibility
description: Additive offline contract for evaluating joint database driver, JVM and server constraints.
layout: doc
permalink: /spec/database-driver-compatibility/
---

The database-driver-compatibility profile evaluates the JVM, database server and optional additional constraints that a driver release documents as one joint tuple. It extends the [compatibility table format](https://velella.sh/ebb/formats/compat.v1/) without changing `ebb.compat.v1` tables or existing positional `supports()` and `requirementsOf()` calls. An `ebb.database-driver-compatibility.v1` result validates against the [JSON Schema](https://velella.sh/ebb/schemas/database-driver-compatibility.v1.schema.json).

## Units and fields

Dates are UTC calendar days in `YYYY-MM-DD` form. Driver artifact identities and versions use Maven Package URLs and `vers:maven/...` ranges (for example `pkg:maven/org.postgresql/postgresql` and `pkg:maven/com.mysql/mysql-connector-j`). The JVM runtime identity is `pkg:generic/java` with `vers:intdot/...` ranges. Database product identities are independent from the driver artifact: PostgreSQL uses `pkg:generic/postgresql` and MySQL uses `pkg:generic/mysql`, both with `vers:semver/...` ranges.

A query carries `subject` (the driver artifact), `version`, one or more `runtimes` (`purl` and `version`) covering the JVM and server axes and any optional third axis, and the optional compatibility filters `evidence` (`all`, `documented` or `declared`), `scope`, `asOf` and `observedAt`. The result records the normalized query, a `status`, a human-readable `reason`, accepted and rejected row identities, and one candidate entry per applicable row with its source and per-constraint `matched`, `mismatched` or `missing` decision. The constraint whose status is `mismatched` identifies the blocking axis while the driver version stays fixed.

## Tuple identity and matching semantics

Each pgJDBC build or Connector/J line is stored as one compatibility row whose `requires` array keeps the JVM minimum and server range together. Driver builds with different JVM minima stay in separate rows; for example pgJDBC Java 8, Java 7 and Java 6 builds are not collapsed into one range. Multiple server arms inside one constraint remain one disjoint VERS range. A driver tuple is supported only when every queried axis matches requirements on the same row. Two independently valid pairs from different rows therefore cannot combine into a valid tuple, and both rows stay rejected.

Varying Java and server versions separately while holding the driver fixed shows which axis blocks. A supported JVM with an unsupported server cannot form a supported driver tuple: the server constraint is `mismatched` and the result is `not-supported`. Documented evidence takes precedence over declared evidence when no evidence filter is requested. An explicit `evidence: "documented"` query ignores declared metadata. A queried axis absent from a row is `missing`, never inferred from another row or another driver release. Undocumented third axes stay `unknown`; missing server information stays unknown rather than being guessed. A row with a `mismatched` axis plus another `missing` axis is still `not-supported`, because a documented mismatch already blocks the tuple, while a row with only `matched` and `missing` axes stays `unknown`. Optional or missing metadata is not constructed into a requirement.

## Unknowns and historical observations

`unknown` means no applicable row exists, no applicable row has a `mismatched` axis and every applicable row leaves at least one queried axis `missing`, documented evidence only covers stable versions, or the query filters out the available evidence kind. `not-supported` means applicable rows exist and at least one constraint on every row is `mismatched`, including rows that also have a `missing` axis. `unresolved` means equally specific and authoritative rows disagree. Lifecycle rules, compatibility rows and historical observations remain separate inputs; secondary discovery sources never become promoted evidence. Archived official compatibility chapters are historical observations tied to their official URL, capture date and row pointer in the pinned selection; a missing server claim remains absent and the reason is recorded.

## Example output

The bundled pgJDBC and Connector/J rows are evaluated offline. The pgJDBC page states the current Java 8 build supports PostgreSQL 8.4 or newer, while older Java 7 and Java 6 build cards state no server range. Connector/J lines map their declared MySQL server and JRE compatibility, including the move from MySQL 8.0 to 8.4 and the explicit 8.1 list of MySQL 5.7, 8.0 and 8.1.

<!-- example: output database-driver-compatibility.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.database-driver-compatibility.v1",
  "query": {
    "subject": "pkg:maven/org.postgresql/postgresql",
    "version": "42.7.15",
    "runtimes": [
      { "purl": "pkg:generic/java", "version": "17" },
      { "purl": "pkg:generic/postgresql", "version": "16.4" }
    ],
    "evidence": "all",
    "scope": "runtime",
    "asOf": null,
    "observedAt": null
  },
  "status": "supported",
  "reason": "one driver row satisfies every queried runtime and server constraint",
  "acceptedRowIds": ["database-driver-compatibility.pgjdbc.42.7.15"],
  "rejectedRowIds": [],
  "candidates": [
    {
      "rowId": "database-driver-compatibility.pgjdbc.42.7.15",
      "subject": "pkg:maven/org.postgresql/postgresql",
      "subjectVers": "vers:maven/42.7.15",
      "kind": "documented",
      "source": {
        "url": "https://jdbc.postgresql.org/download/",
        "title": "pgJDBC download and compatibility",
        "accessedAt": "2026-12-22"
      },
      "status": "supported",
      "constraints": [
        { "purl": "pkg:generic/java", "version": "17", "vers": "vers:intdot/>=8", "status": "matched" },
        { "purl": "pkg:generic/postgresql", "version": "16.4", "vers": "vers:semver/>=8.4.0", "status": "matched" }
      ]
    }
  ]
}
```

## Release verification

The `database-driver-compatibility-7` acceptance key checks a clean packed candidate with `supports()` and `requirementsOf()` against the matching bundled data: a supported pgJDBC Java 17 and PostgreSQL 16 tuple, an unsupported previous PostgreSQL server with a supported JVM, an unsupported JVM, a pgJDBC build whose server axis is undocumented, an undocumented third axis, Connector/J 8.1 with MySQL 5.7, Connector/J 26.10 with MySQL 8.4 and Connector/J 26.10 rejecting MySQL 8.0. The same key runs during release verification against the published package and its matching signed data snapshot. A release record stores the CI run URL, commit, version, artifact digests and result; the published run is the final verification of the release output.
