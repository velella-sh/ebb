# Working on Ebb

Ebb is an open dataset of software lifecycle rules plus a small TypeScript reader. Start with the relevant rule or module and its tests. Read `CONTRIBUTING.md` and `docs/RULES.md` before changing anything under `registry/`.

## Repository Layout

- `src/`: Core library code (`check.ts`, `check-all.ts`, `rules-for.ts`, `replacement.ts`, `purl.ts`, `vers/`).
- `registry/`: Canonical lifecycle rules organized by ecosystem JSON files (`registry/<ecosystem>.json`).
- `schemas/`: JSON schemas for registry, rules, data bundles, and API results.
- `tools/` groups scripts by purpose. Keep entry points in subfolders such as `rules/`, `build/` and `release/`. Update callers and `metrics/tools/inventory.json` together.
- `metrics/<topic>/<name>.json` uses lowercase names and the `schemaVersion`, `measuredAt`, `commit` header. Follow [the metrics format](metrics/README.md) and record moves in `metrics/renames.json`.
- `crates/ebb/`: the Rust port of `src/`, in progress. See `rust/README.md`.
- `crates/ebb-tools/`: the Rust port of `tools/`, in progress and never published.
- `tests/`: Automated test suite (unit, property, conformance, and consumer contracts).
- `docs/`: User documentation and API reference, published to the site.
- `records/`: Decision and release verification records, not published.

## Commands

```bash
npm ci              # Install dependencies
npm run check       # Format check and full test suite
npm run lint:rules  # Validate registry rules against schema and source requirements
npm run api:check   # Validate public TypeScript API surface with API Extractor
npm run size        # Verify packed tarball size stays within budget
npm run bench       # Run performance benchmarks
```

## Review Rules

- A rule needs an authoritative source (vendor announcement, release schedule, registry flag). Blog posts and forum answers are not sources.
- If the source is vague about versions, event, or date, say so and stop. Do not guess.
- Update `sources[].accessedAt` when you access the sources. Replay the evidence gates for rule changes. Passing gates set `provenance.reviewedAt` and record their version in `provenance.reviewer`. Keep historical `reviewers` when present.
- Add cases in `cases/<ecosystem>.json`: one version the rule matches, one it does not.
- Never rename a rule `id`.

## Outside fork submissions

Follow [automatic review](CONTRIBUTING.md#automatic-review-for-outside-forks) for registry-only changes with existing evidence and cases. The rolling seven-day limit is five rules per account, one after a rollback or precision disagreement. Leave deferred PRs open. Fix failing evidence before resubmitting. Keep privileged steps on trusted code and never execute files from an outside submission.

## The "Do Not" List

- **No unrelated edits:** Keep diffs focused exclusively on the claimed issue. Do not reformat untouched files.
- **No new runtime dependencies:** The TypeScript library is strictly zero-dependency (`dependencies: {}`). The Rust crates use only the approved list in `rust/README.md`; changing it is its own pull request.
- **Do not edit vendored fixtures:** Upstream test fixtures (e.g. `tests/purl/fixtures/`) must remain byte-for-byte identical to upstream.
- **Do not use network in core library:** `src/` must remain completely offline. Network access is reserved solely for CLI updates and tool importers.
