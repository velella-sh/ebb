---
title: PyPI yanked releases
description: Complete PyPI file withdrawal snapshots, preserved reasons, reinstatements and fixed-cohort coverage.
layout: doc
permalink: /spec/pypi-yanked/
---

The PyPI yanked workflow records PEP 592 file-yanking flags from the Simple API. Every observed file is keyed by normalized project, PEP 440 version, filename and SHA-256 digest, and each release is aggregated without losing the per-file reason or the distinction between an empty `data-yanked` reason, a missing attribute and a `yanked: false` flag.

## Release states

A release is `complete` only when the project file inventory is complete and nonempty and every file for that version is yanked. A mix of yanked and live files is `mixed` (partial withdrawal), a release with no yanked files is `absent`, and a release whose inventory has missing files, digests or versions is `incomplete`. Only `complete` releases may produce a promoted `removed` rule; partial, absent and incomplete releases never establish a full withdrawal. A yank is a removal event, distinct from end-of-life rules.

## Correction snapshots

Each snapshot records the source URL, capture day, raw response digest, completeness state and file pointers at `/files/<index>/yanked`. Replaying a fixed snapshot sequence compares later observations against earlier ones and reports withdrawn files, reinstated files, changed yank markers and unchanged files. Earlier snapshots and their answers are never rewritten. A live wheel with a yanked sdist is only a partial withdrawal and contributes no rule; restoring the wheel in a later snapshot replays an earlier answer without changing the stored history.

## Fixed-cohort coverage

The frozen selection in `tools/importers/selection/pypi-yanked.json` pins the project cohort, query, cursor, input digests and skipped scopes. The baseline in `tests/importers/recordings/pypi-yanked/baseline.json` records the eligible release keys, cursor and zero initial coverage. The checked-in report `metrics/coverage/pypi-yanked.json` is regenerated with `node dist/tools/coverage/pypi-yanked.js --out metrics/coverage/pypi-yanked.json` and records:

- the selection digest, baseline input digest, cursor and baseline coverage numerator, denominator and unresolved count;
- fixed-cohort coverage with unique verified facts, growth, unresolved records with reasons, and source and archive evidence links for every covered claim;
- source freshness against the 30-day target and precision against matching and nonmatching registry cases;
- the correction replay summary and whether a repeated full replay is byte-identical.

The report separates fixed-cohort coverage from inventory growth. For the pinned cohort, the promoted rules resolve nine of the ten fully yanked releases; `pkg:pypi/urllib3@2.0.1` remains listed as an unresolved complete withdrawal.

## Scheduled refresh

The `pypi-yanked` importer runs in the weekly importer workflow with a four-request cap, checkpointed page resume, replayable recordings and a 30-day freshness target. The review trail preserves existing rule IDs and historical reviewers, and each promoted rule keeps its archive evidence.

## Release verification

The `pypi-yanked-5` acceptance key runs `check()` on a clean packed candidate with matching bundled data against the promoted rules and retained snapshots. It checks positive matches (`requests@2.32.0`, `pip@20.0`, `click@8.2.2` and a synthetic withdrawn fixture), negative neighbors, and the uncertain `urllib3@2.0.1` record that remains unresolved in coverage. It verifies the coverage asset path, digest, numerator, denominator, unknowns and evidence links, and writes a report with the CI run URL, commit, version, artifact digests and result.
