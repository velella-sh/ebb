---
title: NuGet version history
description: Version-specific NuGet deprecation snapshots, preserved listed state and alternates, immutable revisions and fixed-cohort coverage.
layout: doc
permalink: /spec/nuget-version-history/
---

The NuGet version history workflow records every version in a package's registration, including versions NuGet no longer lists. A version is keyed by the lowercased package identity and a canonical NuGet version: numeric parts are normalized (`1.0` equals `1.0.0.0`), build metadata is ignored, and pre-release labels are compared case-insensitively. The listed flag stays separate from deprecation metadata, and the reasons, message and alternate package range are stored as independent fields. Coordinates are only taken from structured registration fields, never parsed from the publisher's message.

## Complete registration snapshots

A snapshot is `complete` only when the registration index and every inline or linked page were read. An interrupted or missing page leaves the snapshot incomplete and is never treated as an empty page. A missing page (HTTP 404 or 410) preserves the prior snapshot; any other request failure aborts the batch before the catalog cursor advances. Each record keeps the URL of the page that published it, so a claim can be traced to the exact response.

## Revisions and corrections

Replaying a later complete snapshot compares it with the earlier one and reports added, changed, withdrawn and unchanged records. A withdrawn deprecation or alternate is only accepted from a complete snapshot. An incomplete snapshot preserves the prior state and reports no withdrawal, so a resumed scan cannot duplicate or accidentally withdraw a record. Fixed snapshot sequences are replayed in order; earlier answers are never rewritten, and a record that returns after a withdrawal is reported as reinstated.

## Version-specific ranges

Consecutive stable listed versions are grouped into a rule range only when their reasons, message and alternate package (identity and range) are identical. Two otherwise similar notices with different alternates produce separate ranges. An unlisted version is not deprecated and always separates runs, so an unlisted-only version cannot be swallowed by a deprecated neighbor's range. CriticalBugs notices keep the existing whole-major requirement.

## Fixed-cohort coverage

The frozen selection in `tools/importers/selection/nuget-version-history.json` pins the package cohort, selection query, catalog cursor, official input URLs, response digests, JSON pointers and skipped scopes. The baseline in `tests/importers/recordings/nuget-version-history/baseline.json` records the eligible version keys, cursor and zero initial coverage. The checked-in report `metrics/coverage/nuget-version-history.json` is regenerated with `node dist/tools/coverage/nuget-version-history.js --out metrics/coverage/nuget-version-history.json` and records:

- the selection digest, baseline input digest, cursor and baseline numerator, denominator and unresolved count;
- fixed-cohort coverage with unique verified facts, growth, unresolved records with reasons, and source and archive evidence links for every covered claim;
- source freshness against the 30-day target and precision against matching and nonmatching registry cases;
- the correction replay summary and whether a repeated full replay is byte-identical.

The report separates fixed-cohort coverage from inventory growth. For the pinned cohort, the promoted rules resolve 204 of the 265 version records that carry deprecation metadata. The 61 unresolved records are 54 unlisted versions, which NuGet hides and which are therefore not deprecated ranges, and 7 listed pre-release versions without a promoted rule.

## Scheduled refresh

The `nuget-version-history` importer runs in the weekly importer workflow. It reads the NuGet catalog from its saved cursor, traverses every changed package's registration before advancing the cursor, checkpoints pages for resume, and keeps the previous snapshot when a page is missing. Only packages the catalog reports as changed are fetched, and saved state keeps snapshots that still carry a claim, so it does not grow with the whole registry. Its state is cached between runs and its freshness target is 30 days.

## Release verification

The `nuget-version-history-6` acceptance key runs `check()` on a clean packed candidate with matching bundled data against the promoted rules and retained snapshots. It checks a positive match (`xunit@2.9.3`), a negative neighbor (`xunit@3.0.0`), an uncertain observed but unpromoted record (`Microsoft.AspNetCore.Mvc@1.0.0-rc2-final`), and synthetic version-specific rules where an unlisted-only version stays unmatched between two deprecated neighbors with different alternates. It verifies the coverage asset path, digest, numerator, denominator, unknowns, growth and evidence links, and writes a report with the CI run URL, commit, version, artifact digests and result.
