---
title: Ebb lifecycle dataset
description: Download, verify, cite, and reproduce versioned Ebb lifecycle snapshots.
layout: doc
permalink: /dataset/
---

Ebb records evidence-backed software deprecation, support, removal, and end-of-life events. One rule row describes one lifecycle event for a versionless Package URL (PURL) and a VERS range. A component can have several rules and can appear in more than one count.

## Download and citation

Choose a `data-vYYYY.MM.DD[.revision]` tag in the [signed data releases](https://velella.sh/ebb/data-releases/). Releases with the research snapshot include `rules.csv`, `rules.jsonl`, optional planning estimates, aggregate tables, and `dataset-manifest.json`. Earlier tags supply the original signed bundle. Data release versions and prediction table versions use separate clocks.

Data is licensed under [CC BY 4.0](https://github.com/velella-sh/ebb/blob/main/LICENSE-DATA). Cite the exact tag and the file or row behind a result. For example, cite Velella, *Ebb lifecycle dataset*, data version YYYY.MM.DD, `counts-by-event.csv`, group `deprecated`, with the release URL and the file's SHA-256 from `DATASET-SHA256SUMS`. [Citation metadata](https://github.com/velella-sh/ebb/blob/main/CITATION.cff) also covers the MIT-licensed reader.

The weekly release workflow checks whether evidence or rule data has changed before producing a new snapshot. The registry tracks a selected set of ecosystems, products, and events. Dates may be absent, source check dates vary, and records can be corrected in later snapshots. A missing row or deadline gives no assurance that a product is supported. Distinct components are counted by the exact published versionless PURL within each group. Component counts across groups can overlap.

## Columns

Rule fields follow the [Lifecycle Format rule schema](https://velella.sh/ebb/schemas/lifecycle/rule.schema.json). CSV and JSONL carry the same fields. Missing values use empty CSV cells and JSON nulls. Columns ending in `Json` store compact JSON as a string, preserving arrays and objects. CSV escapes commas, quotes, and newlines with double-quote quoting.

| Columns | Meaning |
| --- | --- |
| `dataVersion`, `id`, `ecosystem`, `purl`, `vers` | Snapshot version, stable rule identifier, registry ecosystem, affected component, and affected versions |
| `event`, `deadline`, `severity`, `title`, `summary`, `url` | Lifecycle event, announced date if supplied, severity, label, description, and optional rule URL |
| `confidence`, `confidenceNote`, `sourceCheckedAt`, `sourceStatus`, `sourcesJson` | Rule confidence and source evidence |
| `observedAt`, `reviewedAt`, `reviewer`, `provenanceMethod`, `reviewersJson`, `importer`, `importerVersion` | Rule provenance from the original registry, which can omit fields in historical releases |
| `replacement`, `replacementsJson`, `requiresNode`, `requiresPython`, `migrationJson`, `usageJson` | Migration advice, targets, minimum runtimes, and scope matchers |
| `renamedFrom`, `extensionsJson` | Previous identifier when recorded, plus object-valued `x-*` fields |

`predictions.csv` and `predictions.jsonl` contain one estimated end of life per covered component and release line from the separate [prediction table](https://velella.sh/ebb/formats/prediction.v1/). Only the rule export carries announced deadlines. Prediction columns are `dataVersion`, `predictionDataVersion`, `purl`, `line`, `lineVers`, `predictedDate`, `predictedDateLow`, `predictedDateHigh`, `predictedDatePrecision`, `predictionConfidence`, `method`, `modelVersion`, and `evidenceJson`. Estimates have limited coverage and are intended for planning. They do not enter the rule counts.

## Update rhythm

The weekly data release workflow runs on Wednesdays at 07:00 UTC, after the Monday source check and the Tuesday importers. It publishes a new signed snapshot only when evidence or rule data has changed since the previous release. Corrections appear in a later data version, and earlier tags stay available for citation.

## Known gaps

- The registry covers a selected set of ecosystems, products, and events, not the whole software supply chain. Read the [coverage report](https://velella.sh/ebb/coverage-report/) before treating a missing row as support.
- Some rules have no announced date, so their `deadline` cell is empty.
- Each rule carries the day its sources were checked. Check `sourceStatus` before relying on an old check.
- Prediction estimates are for planning only and do not enter the rule counts.
- Component counts across groups can overlap, as described above.

## Verify and reproduce

Download the raw bundle, prediction table if present, checksum, signature, and snapshot files from the same release. Verify the signed checksum before trusting its contents. Run these commands from the download directory with Cosign and an SHA-256 utility.

```sh
cosign verify-blob --bundle DATASET-SHA256SUMS.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(tags/data-v[0-9]{4}\.[0-9]{2}\.[0-9]{2}(\.[0-9]+)?|heads/main)$' \
  DATASET-SHA256SUMS
sha256sum --check DATASET-SHA256SUMS
```

The manifest records the data version, row count and SHA-256 of the precise bundle and optional prediction table. The raw bundle also has its own [signature](https://velella.sh/ebb/verify/).

Build the tools from the release's source checkout. Replay uses only the released `rules.jsonl`. Each CSV counts rule rows and distinct PURLs by ecosystem, event, or announced deadline month. An `undated` bucket counts rules without a deadline.

```sh
npm ci
npm run build
node dist/tools/release/dataset-export.js rebuild --rules /path/to/snapshot/rules.jsonl --out scratch/ebb-replay
for table in /path/to/snapshot/counts-by-*.csv; do
  cmp "$table" "scratch/ebb-replay/${table##*/}"
done
```

To generate the flat files and counts again, use `node dist/tools/release/dataset-export.js snapshot --bundle BUNDLE --predictions PREDICTION_TABLE --out DIRECTORY`. Omit `--predictions` for historical bundles without a matching archived prediction table.

## Public archives

Hugging Face mirroring runs after a signed GitHub data release when enabled. Each mirrored version lives at `snapshots/<data version>/` and the dataset card points to the newest version. The GitHub release is the checksum and signature source.

A repository administrator can enable the mirror by creating an initialized public Hugging Face dataset repository, setting the repository variable `EBB_HF_DATASET` to its `owner/name`, and configuring the GitHub Actions secret `EBB_HF_TOKEN` with write access to that dataset. Configure the token before setting the variable.

For Zenodo, repository linking archives GitHub source snapshots. A DOI that cites the research data must resolve to a versioned record containing the signed snapshot assets. Enable archiving for stable releases and check the exact files and license on the resulting record. The GitHub integration can process published prereleases, so use build-only workflow artifacts for prerelease testing while automatic archiving is enabled. If the integration archives only the source ZIP, deposit the dataset files as a CC BY 4.0 dataset record and link to the source release. Record the concept DOI here after publication and cite a version DOI for individual results.
