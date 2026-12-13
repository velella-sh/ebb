---
title: Release metadata format
description: Optional per-version publication dates and source-dated usage for npm and PyPI packages.
layout: doc
permalink: /formats/release-metadata/
---

# Release metadata (`ebb.release-metadata.v1`)

`registry/tables/release-metadata.json` records when covered npm and PyPI versions were first published. The static API serves the same bytes at `/release-metadata.json`, and `@velella/ebb/release-metadata` reads them offline, so both surfaces agree. Every field is optional for a consumer: a package or version the table does not cover is `unknown`, never estimated.

<!-- example: output release-metadata.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.release-metadata.v1",
  "rows": [
    {
      "purl": "pkg:npm/left-pad",
      "source": { "url": "https://registry.npmjs.org/left-pad", "accessedAt": "2026-12-13" },
      "releases": [{ "version": "1.3.0", "releasedAt": "2018-04-09" }],
      "usage": {
        "metric": "downloads",
        "scope": "package",
        "value": 1759358,
        "period": { "start": "2026-12-06", "end": "2026-12-12" },
        "observedAt": "2026-12-13",
        "source": { "url": "https://api.npmjs.org/downloads/point/last-week/left-pad", "accessedAt": "2026-12-13" }
      }
    }
  ]
}
```

## Contract

- `releasedAt` is the UTC calendar day of the version's first publication. npm uses the packument `time` entry. PyPI uses the earliest file upload time of the release.
- Age is never stored. Readers compute whole days from `releasedAt` to a reference day (`asOf`, default today in UTC). A reference day before the release yields `ageDays: null`. A reader must not return a negative age.
- `usage` appears only when the registry itself publishes a number. npm publishes package-level weekly downloads. PyPI's API publishes none, so PyPI rows omit `usage`. Each number carries its `scope`, measurement `period`, `observedAt` day and `source`.
- Records without `usage`, and tables written before it existed, stay valid.

## Reading it

```ts
import { releaseMetadata } from "@velella/ebb/release-metadata";

releaseMetadata("pkg:npm/left-pad", "1.3.0", { asOf: "2026-12-13" });
// { status: "known", releasedAt: "2018-04-09", ageDays: 3170, source, usage }
releaseMetadata("pkg:npm/left-pad", "9.9.9"); // { status: "unknown" }
```

Conformance vectors live in `tests/release-metadata/vectors.json`. Regenerate rows with `node dist/tools/importers/release-metadata.js npm:<name> pypi:<name> --versions 12 --out registry/tables/release-metadata.json`. The table has a 256 KiB budget, enforced by the packed-consumer test.
