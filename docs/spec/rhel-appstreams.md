---
title: RHEL Application Streams
description: Scoped Red Hat Enterprise Linux Application Stream support windows from official lifecycle tables and fixed-cohort coverage.
layout: doc
permalink: /spec/rhel-appstreams/
---

The RHEL Application Streams workflow records Red Hat's public Application Streams lifecycle tables, the retired rolling streams table and the RHEL life cycle API through `vendor-page.ts`. Each row preserves the RHEL major, module, stream, release month, retirement or maintenance-end month, JSON row pointer and row notes. Date-only month text uses the last day of that month (`May 2025` becomes `2025-05-31`); sortable `data-order` values are kept, and a visible label that differs from its sortable value is preserved as a row note.

## Scoped claims

Application Streams are promoted as `supportContext` distribution claims in `registry/distro.json`, keyed by OS major, module and stream:

- `scope.distribution` is `redhat`, `scope.release` is the RHEL major and `scope.stream` is the stream value.
- The package alias maps to the stream's RPM package, such as `pkg:rpm/redhat/php`, `pkg:rpm/redhat/php8.4`, `pkg:rpm/redhat/go-toolset` or `pkg:rpm/redhat/postgresql-server`. An alias that differs from the module name carries its Red Hat documentation URL and access date; aliases without evidence are not applied.
- `vers:rpm/>=<stream>|<next-stream>` covers that stream's patch builds.
- Short-lived rows use their published retirement month. Retired rolling streams use the retired rolling table's maintenance-end month.
- A stream whose deadline has passed as of the observation date carries both a `supported` historical claim and an `end-of-life` claim effective the following day, so a retired stream and a live sibling on the same host release resolve differently with or without `asOf`. A live stream carries only its `supported` window and resolves to `unknown` after its recorded deadline.

## Constrained inheritance

Only streams the source explicitly calls coextensive inherit the RHEL major maintenance-support end date from the Red Hat life cycle API:

- Full Life Application Streams ("a single stream that extends the duration of the underlying RHEL release"):
- Rolling Application Streams ("fully supported for the full life of the Red Hat Enterprise Linux major release").

Those claims cite both the Application Streams table and the life cycle API. Short-lived rows never inherit the host date. Retired rolling rows use their own maintenance-end date. Dependent streams ("only supported as used by the depending Application Streams and not standalone") are not promoted. Without a matching stream scope, `check(purl, version, { context })` reports `distribution: "unknown"` with no conditions or sources rather than extending a stream retirement to the host release.

## Unresolved records and snapshots

Records without a single evidenced package alias or with dependent-only support stay out of the promoted registry claims and are listed with reasons in the importer notes and coverage report. Snapshots keep lifecycle tables, historical retired rolling observations and compatibility constraints (platform dates, aliases and unresolved reasons) in separate sections. When a refreshed response is partial or has unexpected table columns or row cells, the refresh and importer reject it so the prior complete snapshot stays in place instead of reversing earlier answers; checkpointed replay resumes from the last complete page and keeps the original observation date.

## Fixed-cohort coverage

The frozen selection in `tools/importers/selection/rhel-appstreams.json` pins the 13-key RHEL 8, 9 and 10 cohort, query, cursor, input URLs, access dates, SHA-256 digests, JSON pointers and skipped scopes. The baseline in `tests/importers/recordings/rhel-appstreams/baseline.json` records 13 eligible keys, zero initial coverage and the selection and input digests. The checked-in report `metrics/coverage/rhel-appstreams.json` is regenerated with `node dist/tools/coverage/rhel-appstreams.js --out metrics/coverage/rhel-appstreams.json` and records:

- the selection and baseline digests, cursor, baseline denominator, numerator and unresolved count;
- fixed-cohort coverage with unique verified facts, growth, per-key claims, matching and nonmatching versions, evidence links, and unresolved records with reasons;
- source freshness against the 90-day `rhel-appstreams` importer target and precision over matching and nonmatching versions;
- inventory growth separately from fixed-cohort coverage and whether a repeated replay is byte-identical.

The frozen cohort has 11 verified keys and 2 unresolved keys: `.NET 8.0` on RHEL 8 ships multiple SDK and runtime RPMs named by no single table package, and `389-ds 1.4` on RHEL 8 is solely a dependent stream. Inventory growth counts 13 new claims while fixed-cohort coverage counts 11 verified facts.

## Scheduled refresh

The weekly `Refresh RHEL Application Streams` workflow runs `node dist/tools/importers/rhel-appstreams.js --record` against the public Red Hat pages and life cycle API with checkpointed, bounded requests. When claims change beyond source access dates it rewrites the recording, snapshots, selection input digests, baseline digests, scoped registry claims, coverage report and expected replay draft hash, then opens or updates an automation pull request. An identical replay writes nothing, and a partial response is rejected so the prior complete snapshot stays in place.

## Release verification

The `rhel-appstreams-5` acceptance key runs `check(purl, version, { context })` on a clean packed candidate with matching bundled data. It checks positive streams, negative neighbors and host-release mismatches, the retired-versus-live sibling pair (`php` 8.1 versus 8.2 on RHEL 9), missing-stream uncertainty, inherited dates, unresolved `.NET` and `389-ds` records, the coverage asset path, digest, numerator, denominator, unknowns and evidence links, and writes a report with the CI run URL, commit, version, data version, artifact digests, cases and result.
