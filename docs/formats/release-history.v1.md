---
title: Release history v1
description: Publisher-backed release lines and installed-version commands.
layout: doc
permalink: /formats/release-history/
---

The release history table ships at `@velella/ebb/registry/tables/release-history.json`. Its schema is `ebb.release-history.v1`. Each product has a catalog ID, one or more Ebb package identities, and a publication history. Package identities come from the recorded endoflife.date identifier catalog and reviewed Ebb aliases. The source configuration can explicitly include a reviewed product identity whose publisher only supplies release history. Publication facts come from publisher tags, official archives, or first-party package registries.

`history.lines[].first` is the earliest version in that line found in the cited archive. `latest` is optional and gives the highest stable version found in the reviewed snapshot. `history.source` and `history.archives` identify the evidence and when it was read. `history.gap` records known archive limitations. `versionCommand` is an optional command documented by the publisher for checking an installed version. Its documentation is identified by `versionCommandSource`.

```ts
import { lookupProduct } from "@velella/ebb/lookup";

const rails = await lookupProduct("pkg:gem/rails");
console.log(rails.history?.lines.find((line) => line.id === "2.3")?.latest);
console.log(rails.versionCommand);
```

The `ebb versions --json` output uses the same optional fields. The CLI output schema provides a `versions-with-history` definition that validates them. The existing `lines` array continues to report lifecycle rules and carries `latest` when a history line has the same ID. The separate `history.lines` array includes releases with no lifecycle rule. A release entry alone supplies no support date. The CLI omits snapshot metadata from an `--as-of` query before the sources were read. Version commands are text for the caller to use.

## Refreshing the inventory

Build Ebb, then run `node dist/tools/importers/release-history.js --write` to read the reviewed sources. The importer supports `--captures DIR` for replay from saved HTTP bodies and Git tag lists named in its source configuration. Match `--date YYYY-MM-DD` to the capture day. Repeat `--product ID` to refresh selected products while keeping the existing snapshots for the other entries. Review changed line boundaries, tag conventions, and archive gaps against the original sources before committing the table and the [coverage inventory](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/release-history.json). Lifecycle rules use the usual rule evidence gates.

The Go and Python conformance readers consume the same installed CLI vectors as the TypeScript tests. The vectors cover historical and current Rails lines, an Ebb alias for Node.js, a product without a version command, an older reference day, and a legacy product.
