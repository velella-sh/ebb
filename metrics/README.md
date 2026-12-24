# Repository measurements

Use `metrics/<topic>/<name>.json`. Topic directories may nest for related evidence. Use lowercase ASCII letters and digits separated by hyphens, with dots for numeric versions. A date or month alone identifies a time series entry. For example, `coverage/2026-12-14.json` and `scorecard/after-0.2.5.json` follow the same pattern. The root [rename map](renames.json) maps old repository paths to new paths. Markdown, JSON Lines and compressed source captures keep their native formats.

Every JSON document is an object with these fields.

- `schemaVersion` defaults to `ebb.metrics.v1`. Keep the domain schema identifier when one already exists.
- `measuredAt` records the ISO date or UTC timestamp of the measurement. Use `null` when unknown.
- `commit` identifies the measured Git revision as a full SHA, or `null` when unknown or inapplicable.

Keep report fields alongside the header. Store lists under `items`. Use `metric` in [the writer](../tools/metrics/header.ts) to preserve source dates and make repeated offline runs reproducible. Never substitute the migration time or checkout revision for missing historical provenance.

## Precision audits

Each `precision/<date>.json` file carries `sampled`, `confirmed`, `disagreed`, `checked`, `coverage` and `correctness` for every group and, under `totals`, for the whole sample. `checked` is `confirmed + disagreed`, `coverage` is `checked / sampled` and `correctness` is `confirmed / checked`. A ratio with a zero denominator is `null`. Audits recorded before these fields existed yield the same numbers from `size`, `disagreements` and `unverified`.

## Accepted accuracy differences

The accuracy gate compares each row with the newest recorded benchmark. To accept a sourced difference until the next benchmark, add `accuracy/accepted/<product>-<cycle>-<field>.json` on `main` with the usual header plus `product`, `cycle`, `field` and `reason`. One file per row keeps pull requests from conflicting.
