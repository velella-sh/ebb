---
title: Lifecycle data bundle format
description: Contents, versioning, and attribution of the Ebb lifecycle data bundle.
layout: doc
permalink: /data/
---

Every package ships lifecycle rules for offline use. The project also publishes signed data bundles between package releases. See [verification](verify.md#trust-model-and-verification) for signatures and release logs, and [data freshness](freshness.md#using-it-from-code) for updating, pinning and comparing installed data.

## What is in a bundle

Ebb data bundles package lifecycle registries, GitHub Actions SHA maps, and OSV cross-references (`registry/osv.json`) into content-addressed archives:

- **Bundle v2 (`ebb.data-bundle.v2`)**: Includes a monotonically increasing `sequence` number for rollback protection, UTC `createdAt` timestamp, per-file digests and sizes, and a `digestList` for fast delta diffing. Also supports optional gzip compression (`.json.gz` saving >70% transfer size) and scoped per-ecosystem bundles. See [data-bundle.v2.schema.json](https://github.com/velella-sh/ebb/blob/main/schemas/data-bundle.v2.schema.json).

For new official data releases, the sequence is the one-based position in the signed release log.

Releases may also publish `ebb-data-<version>.delta.json`, a bounded copy/insert recipe from the previous signed bundle for offline reconstruction. The full bundle remains the fallback and the only input old readers need. When the base and target together exceed 32 MiB, the asset is named `ebb-data-<version>.delta-large.json`: readers up to 0.3.2 ignore it and download the full bundle. A release stops if the full bundle exceeds 20 MiB. See [incremental data updates](https://velella.sh/ebb/spec/incremental-data-updates/) and the [offline delta workflow](offline.md#2b-apply-an-offline-delta).

A data release is published daily when the data changed, so the delta starts from the previous release. A reader that is further behind downloads the full bundle.

Each release page shows a one-page summary of what changed (`release-summary.md`). The full list is attached as `release-notes.md` and `data-diff.json`.

Building the bundle is deterministic: the same registry files and build parameters yield identical bytes.

### OSV advisories

`registry/osv.json` maps lifecycle rule ids to OSV advisory identifiers that have **no fixed version** for that package. The `osv` [importer](/importers/) drafts those rows at maintainer time from the OSV API; reading the data never calls OSV.

## The line index

A data release also carries `ebb-lines-<version>.idx`, the [release line states](spec/line-states.md) of the crawled packages in the [line index format](spec/line-index.md), with its Sigstore bundle. It is built from the newest [registry crawl](registry-crawl.md) on `main`, so its observation days can be older than the release. A release made before any crawl of `main` succeeded has none. The newest one is also at `data-latest` as `ebb-lines-latest.idx`. Verify it with `cosign verify-blob`, then read it:

<!-- example: illustrative reads an index downloaded from a data release -->
```js
import { readFile } from "node:fs/promises";
import { openLineIndex } from "@velella/ebb";

const index = await openLineIndex(await readFile("ebb-lines-latest.idx"));
const states = await index.lookup("pkg:npm/webpack");
```

## The dependency graph

Data releases with a completed registry crawl also include the signed
[dependency graph](spec/dependency-graph.md). `ebb-dependency-history-<version>.idx`, which
[resolves a dependency tree at a date](spec/tree-at-date.md) for npm, PyPI or crates.io, is
[not published yet](https://github.com/velella-sh/ebb/issues/3470).

## Trust model and verification

A detached Sigstore bundle binds the downloaded file to the Ebb data release workflow. The [verification guide](verify.md#trust-model-and-verification) explains the trusted issuer, workflow identity, validation steps and rollback checks.

## License and attribution

Ebb's code is [MIT](https://github.com/velella-sh/ebb/blob/main/LICENSE). The data, meaning the registry JSON under `registry/` and the schemas under `schemas/`, is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([`LICENSE-DATA`](https://github.com/velella-sh/ebb/blob/main/LICENSE-DATA)), which allows use and redistribution, including commercially, with attribution and an indication of changes. See [`ATTRIBUTION.md`](../ATTRIBUTION.md).

To reuse the dataset, credit it and link the license, for example:

> Lifecycle data from Ebb (`@velella/ebb`), by Armin Azimi and Ebb contributors, licensed under CC BY 4.0. https://github.com/velella-sh/ebb

Every rule carries its own `sources` (title, URL, and the `accessedAt` day it was read) and `reviewedAt`, so a consumer can trace a claim back to the page that states it and the date it was retrieved. `registry/sources.lock.json` records the current title and final URL of each cited page for maintainers and stays out of the published package. The upstream facts remain subject to the terms of the pages they come from; the license covers Ebb's selection, arrangement, normalization, and original text. Product and project names are trademarks of their owners and do not imply endorsement.
