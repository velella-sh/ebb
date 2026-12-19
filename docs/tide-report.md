---
title: Tide report
description: A monthly digest of lifecycle deadlines and recent evidence from signed Ebb data.
layout: doc
permalink: /tide-report/
---

Tide prepares a monthly digest from the signed Ebb dataset used by the site. Each deadline points to its rule and the rule's original evidence.

## What each report covers

- **Ending this month** lists announced deadlines from the first through the last UTC day of the month.
- **Ending in the next 90 days** includes additional announced deadlines after the month ends, through 90 days after the report's first UTC day.
- **Predicted ends** lists only dates the signed rules mark as estimates, together with their rule confidence. A month-precision date stays a month.
- **New and changed rules last month** compares signed snapshots when both are available. The earlier snapshot must predate the previous month and the later one must be the last snapshot dated within it. Announced deadlines that fell during the previous month appear separately.

A preview records its UTC reference day and signed data version. Empty sections stay visible and explain whether the snapshot has no matching deadlines or lacks a comparison baseline.

## Report archive

- [December 2026](https://velella.sh/ebb/tide-report/2026-12/) — report, signed data and share card

## Follow Tide

- Use **Watch → Custom → Discussions** on the [Ebb repository](https://github.com/velella-sh/ebb) to receive Discussion notifications. Public reports appear in [Announcements](https://github.com/velella-sh/ebb/discussions/categories/announcements).
- Browse the [monthly deadlines](https://velella.sh/ebb/upcoming/#deadlines-by-month) for the announced dates included in the site's signed snapshot.
- Subscribe to the [Atom data-release feed](https://velella.sh/ebb/atom.xml) for signed data updates.
- Open a completed [Tide preview run](https://github.com/velella-sh/ebb/actions/workflows/tide-report.yml) and download its month-named artifact for the Markdown and PNG. Scheduled previews run on the first Monday in UTC. The workflow also accepts a requested month when run manually.

## Publish a reviewed report

The [Tide workflow](https://github.com/velella-sh/ebb/actions/workflows/tide-report.yml) creates a preview by default. A maintainer can use **Run workflow** with the reviewed UTC month and **Publish the generated report in Announcements** selected. Rerunning publication for that period reuses the same Discussion and edits the body only if the generated content changed. An unsuccessful publication opens an issue with a link to the run.

After publication, add the reviewed report in `docs/tide-report/YYYY-MM.md` and its PNG in `docs/assets/tide-report/YYYY-MM/`. Link the signed source artifacts used by that report and add the month to the archive above. Keep the earlier entries when adding a report.

Scheduled runs stay in preview mode until a maintainer sets the repository Actions variable `TIDE_PUBLISH_MONTHLY` to `true`. The first Monday is determined from the original run date in UTC.

## Reproduce a preview

Build the tools with `npm ci` and `npm run build`. Download the complete signed Ebb bundle, detached signature, signed `release-log.jsonl` and its signature into one directory. Pass the month, verified data pin and artifact paths to `node dist/tools/docs/tide-report.js`. The month fixes the UTC reference day.

```bash
node dist/tools/docs/tide-report.js \
  --month 2026-12 --data-version 2026.11.11 \
  --sha256 09f3f558e6708b6f7ec8fd4df0494601d4c1c99eb50526f7db20591a3852f3a4 \
  --bundle ebb-data-2026.11.11.json \
  --signature ebb-data-2026.11.11.json.sigstore.json \
  --historical-verifier /path/to/ebb-0.2.0/node_modules/@velella/ebb > tide-report.md
```

For a PNG, add `--site-tools <node_modules> --card tide-card.png` with the site's pinned Mizzen and Lateen packages installed. The preview uses the site's existing SVG template, font and brand asset. When the signed log identifies both snapshots for a comparison, supply the earlier artifact with `--previous-bundle <bundle.json>` and keep its `.sigstore.json` file beside it. The signed log supplies the earlier snapshot's version and expected digest.

To reproduce the workflow's historical selection and comparison, add `--release-repository velella-sh/ebb` with an authenticated GitHub CLI. The generator verifies the signed release log before downloading historical bundles and uses its digests to verify those bundles.
