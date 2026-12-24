# Weekly gap discovery

The weekly coverage job runs discovery on main after building the signed coverage report. To replay it, build the tools, set `GITHUB_REPOSITORY=velella-sh/ebb`, authenticate the GitHub CLI, and use a fresh directory.

```sh
node --experimental-strip-types tools/gap-discovery/inputs.ts "$inputs"
node dist/tools/gap-discovery/weekly.js "$day" "$inputs/results.jsonl" "$report/coverage-report.json" "$inputs/outcomes"
```

The repository scan is quarterly. When updating the public search snapshot and pins, update the release tag in the input script and metrics and the results digest in the collector together. Only matching public commits, repository-owned sample lockfiles with public npm URLs, and package identities from the coverage report are eligible. A component with any registry rule is already covered, even when its installed version has no finding.

The manifest selects one primary importer per supported type. npm uses the ranking's seven-day window, NuGet and Packagist use lifetime downloads. A rotating batch of up to 200 extra npm queries bounds the cost of scoped packages. Unmeasured packages remain excluded. The weekly data PR updates the two JSONL files under `metrics/coverage` without changing any ranked selection.

Importer jobs opt in with `--gap-candidates`. They record per-package outcomes in small artifacts from the main schedule. A draft takes precedence over an observed package with no event. A skipped package needs three distinct failed observation dates to count as repeatedly failing. Missing evidence leaves the package pending. The coverage job deduplicates replayed outcomes and records the first terminal outcome. Only the existing evidence gates can promote a draft. A no-event or failing package is not sent again. Each answer keeps the workflow run that produced it, and a failed check keeps the importer note that explains it.

The release key `gap-discovery-6` runs `node dist/tools/gap-discovery/page.js` against the deployed gaps table and the committed weekly totals.
