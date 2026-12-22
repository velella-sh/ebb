---
title: npm version depth
description: Version-level npm deprecation ranges, immutable correction snapshots and fixed-cohort coverage.
layout: doc
permalink: /spec/npm-version-depth/
---

The npm version depth workflow resolves publisher deprecation flags down to individual versions. It reads every version in the compact npm packument independently of `dist-tags`, keeps the exact flagged versions, messages and raw source revision, and emits bounded VERS ranges that match only the evidenced versions.

## Range compression

Flagged versions with the same message form runs inside a major line. An unflagged prerelease inside a run stays transparent and is excluded explicitly; an unflagged stable version or a different message ends the run. Adjacent complete majors with the same message merge only when every published version in the interval carries that message. A lone flagged patch or a sparse set becomes an exact version or a bounded range with `!=` exclusions, and the upper bound keeps later releases clear.

With versions `1.0.0` through `1.0.2` and only `1.0.1` flagged, the importer emits `vers:npm/1.0.1`. The flagged patch matches while `1.0.0`, `1.0.2` and an unflagged prerelease stay clear.

## Correction snapshots

Each observation records the source URL, digest, revision, capture day and `/versions/<version>/deprecated` pointer. Replaying a fixed snapshot sequence compares later observations against earlier ones and reports withdrawn deprecations, changed messages, additions and unchanged claims. Earlier snapshots are never rewritten.

## Fixed-cohort coverage

The frozen selection in `tools/importers/selection/npm-version-depth.json` pins the package cohort, query, cursor, input digests and skipped scopes. The checked-in report `metrics/coverage/npm-version-depth.json` is regenerated with `node dist/tools/coverage/npm-version-depth.js --out metrics/coverage/npm-version-depth.json` and records:

- the selection digest and baseline digest, with the baseline numerator and denominator;
- fixed-cohort coverage with unique verified facts, growth, unresolved records with reasons, and evidence links for every covered claim;
- source freshness against the 30-day target and precision against matching and nonmatching registry cases;
- the correction replay summary and whether a repeated full replay is byte-identical.

The report separates fixed-cohort coverage from inventory growth. The promoted `npm.package.rimraf.major-4.deprecated` rule resolves the 15 rimraf 4.0.0 through 4.3.0 records, while the 9 newer glob records remain listed as unresolved.

## Scheduled refresh

The `npm-version-depth` importer runs in the weekly importer workflow with a three-request cap, checkpointed page resume, replayable recordings and a 30-day freshness target. The review trail preserves existing rule IDs and historical reviewers, and each promoted rule keeps its archive evidence.

## Release verification

The `npm-version-depth-6` acceptance key runs `check()` on a clean packed candidate or the published package with matching bundled data. It checks positive matches (`rimraf@4.0.0`, `rimraf@4.3.0` and a synthetic flagged middle patch), negative neighbors and unflagged prereleases, and an uncertain record that remains unresolved in coverage. It verifies the coverage asset path, digest, numerator, denominator, unknowns and evidence links, and writes a report with the CI run URL, commit, version, artifact digests and result. The same key runs again during release verification against the published output.
