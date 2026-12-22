---
title: Cargo yanked versions
description: Crate version withdrawal snapshots from the sparse index, preserved yank and unyank history and fixed-cohort coverage.
layout: doc
permalink: /spec/cargo-yanked/
---

The Cargo yanked workflow records the yank flag of every version in the crates.io sparse index that Cargo itself reads. Each observation is keyed by crate, exact version and index revision (the SHA-256 of the response body), and each filled index line keeps its `cksum`, so a version is identified by content and not by its position in the file.

## Release states

A crate version is `yanked` (the maintainers withdrew it) or `live`. There is no crate-wide state: a yanked version never retires the crate, and adjacent versions keep their own answer. A response with an unreadable line, a missing checksum, a repeated version or no versions at all is `incomplete`; it may prove a new withdrawal from a complete line but it never reverses a prior yank.

## Correction snapshots

Each snapshot records the source URL, capture day, raw response digest, completeness state and a JSON pointer at `/lines/<index>/yanked`. Replaying a fixed snapshot sequence compares later observations with earlier ones and reports withdrawn versions, reinstated versions, changed records, first observations, missing lines, carried answers and unchanged versions. Consecutive identical observations collapse into one, so `false, true, true, false` yields exactly two changes: one withdrawal and one reinstatement. Earlier snapshots and their answers are never rewritten, and a version missing from a later response keeps its earlier state instead of appearing reinstated.

## Fixed-cohort coverage

The frozen selection in `tools/importers/selection/cargo-yanked.json` pins the crate cohort, query, cursor, input digests and skipped scopes. The baseline in `tests/importers/recordings/cargo-yanked/baseline.json` records the 37 eligible `crate@version` keys, the cursor and zero initial coverage. The checked-in report `metrics/coverage/cargo-yanked.json` is regenerated with `node dist/tools/coverage/cargo-yanked.js --out metrics/coverage/cargo-yanked.json` and records:

- the selection digest, baseline input digest, cursor and baseline coverage numerator, denominator and unresolved count;
- fixed-cohort coverage with unique verified facts, growth, unresolved records with reasons, and source and archive evidence links for every covered claim;
- source freshness against the 90-day target of the `rust-2` importer and precision against matching and nonmatching registry cases;
- the correction replay summary and whether a repeated full replay is byte-identical.

The report separates fixed-cohort coverage from inventory growth. For the pinned cohort, the promoted rules resolve 34 of the 37 currently yanked versions. The three yanked `tempfile` versions stay unresolved: `rust.crate.tempdir.unmaintained` already recommends `tempfile` as its successor, and a partial yank rule for that crate needs a maintainer decision before both can be true.

## Scheduled refresh

The `rust-2` importer runs in the weekly importer workflow against the crates.io sparse checkout, with checkpointed response resume, replayable recordings and a 90-day freshness target. The review trail preserves existing rule IDs and historical reviewers, and each promoted rule keeps its archive evidence.

## Release verification

The `cargo-yanked-5` acceptance key runs `check()` on a clean packed candidate with matching bundled data against the promoted rules and retained snapshots. It checks positive matches (`bytes@1.6.0`, `tower@0.4.9` and a synthetic withdrawn fixture), negative neighbors, the unpromoted `tempfile@3.0.0` record, and the replayed `bytes@99.9.0` version that was withdrawn and restored: it stays live and its withdrawal remains in the correction history. It verifies the coverage asset path, digest, numerator, denominator, unknowns and evidence links, and writes a report with the CI run URL, commit, version, artifact digests and result.
