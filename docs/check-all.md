---
title: "Batch checking with checkAll"
description: "Synchronously evaluate SBOMs and lockfiles with exact input order, pair deduplication, summary counts, and positional error entries."
layout: doc
permalink: /check-all/
---

[`checkAll(items)`](https://github.com/velella-sh/ebb/blob/main/src/check-all.ts) checks a batch of components synchronously on top of [`check`](https://github.com/velella-sh/ebb/blob/main/src/check.ts) and returns both positional outcomes and batch counts:

> [!NOTE]
> `checkAll` runs synchronously with zero network requests. It deduplicates identical `(purl, version)` pairs while preserving exact input ordering and returning a complete summary.

```ts
import { checkAll } from "@velella/ebb";
import { isCheckAllError } from "@velella/ebb/errors";
```

By design, `checkAll` never reads SBOM or lockfile files and never touches the network; only the first evaluation loads Ebb's active local rule index (later calls reuse the warm index). Map your SBOM components or lockfile entries into `{ purl, version }` objects before calling it.

## CycloneDX SBOM example

The runnable example below builds a CycloneDX `1.5` component list modeled on [`tests/check-all/fixtures/sbom.json`](https://github.com/velella-sh/ebb/blob/main/tests/check-all/fixtures/sbom.json), adding two invalid entries (`"pkg:"` and a component with no `version`) and keeping a duplicated dependency (`request@2.88.2`).

```ts
import { checkAll } from "@velella/ebb";
import { isCheckAllError } from "@velella/ebb/errors";

const sbom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  components: [
    { name: "express", version: "4.21.0", purl: "pkg:npm/express@4.21.0" },
    { name: "request", version: "2.88.2", purl: "pkg:npm/request@2.88.2" },
    { name: "node-sass", version: "9.0.0", purl: "pkg:npm/node-sass@9.0.0" },
    { name: "dotnet", version: "9.0.0", purl: "pkg:generic/dotnet@9.0.0" },
    { name: "nodejs", version: "22.12.0", purl: "pkg:github/nodejs/node@22.12.0" },
    { name: "request", version: "2.88.2", purl: "pkg:npm/request@2.88.2" },
    { name: "broken-purl", version: "1.0.0", purl: "pkg:" },
    { name: "express", purl: "pkg:npm/express" },
    { name: "@types/node", version: "22.10.0", purl: "pkg:npm/%40types/node@22.10.0" },
  ],
};

const { results, summary } = checkAll(
  sbom.components.map((component) => ({
    purl: component.purl ?? component.name,
    version: component.version ?? "",
  })),
);

const findings = results.filter((entry) => !isCheckAllError(entry) && entry.status !== "ok" && entry.status !== "no-data");
const errors = results.filter(isCheckAllError);

console.log(JSON.stringify({ summary, findingCount: findings.length, errors }, null, 2));
```

Output:

```json
{
  "summary": {
    "total": 9,
    "byStatus": {
      "ok": 1,
      "deprecated": 2,
      "unsupported": 1,
      "end-of-life": 1,
      "removed": 0,
      "scheduled": 1,
      "no-data": 1
    },
    "byEvent": {
      "deprecated": 5,
      "unsupported": 1,
      "end-of-life": 1,
      "removed": 0,
      "scheduled": 1
    },
    "errors": 2
  },
  "findingCount": 5,
  "errors": [
    {
      "status": "error",
      "index": 6,
      "code": "invalid-purl",
      "message": "PURL is missing a type: pkg:"
    },
    {
      "status": "error",
      "index": 7,
      "code": "invalid-version",
      "message": "Invalid version \"\"."
    }
  ]
}
```

Notice what happens in that run:
- `results.length === 9` and `results[i]` stays aligned with `sbom.components[i]` — nothing is sorted or dropped.
- `request@2.88.2` appears at indexes `1` and `5`. `(purl, version)` is judged once, both positions receive the cached [`CheckResult`](result-model.md), and both occurrences contribute to `summary`.
- Index `6` (`"pkg:"`) and index `7` (missing `version`) produce positional `CheckAllError` objects without aborting index `8` (`@types/node@22.10.0`).
- `byStatus` counts each valid item once by its primary verdict (`ok: 1`, `no-data: 1`, `deprecated: 2`, `unsupported: 1`, `end-of-life: 1`, `scheduled: 1`, total valid `7`, plus `errors: 2` equals `total: 9`). `byEvent` counts every matched rule event across valid items (`request@2.88.2` matches two `deprecated` rules twice, and `node-sass@9.0.0` matches both an `end-of-life` rule and a `deprecated` rule, giving `byEvent.deprecated === 5`).

Every valid entry in `results` has the schema documented in [Result model](result-model.md):

<!-- example: output result.v1.schema.json -->
```json
{
  "schemaVersion": 1,
  "status": "end-of-life",
  "matches": [
    {
      "ruleId": "npm.package.node-sass.eol",
      "event": "end-of-life",
      "date": "2024-07-24",
      "daysLeft": null,
      "replacement": "sass",
      "sources": [
        {
          "title": "Node Sass is end-of-life",
          "url": "https://sass-lang.com/blog/node-sass-is-end-of-life/",
          "accessedAt": "2026-12-06",
          "archiveUrl": "https://web.archive.org/web/20260818133648/https://sass-lang.com/blog/node-sass-is-end-of-life/",
          "archivedAt": "2026-08-18"
        },
        {
          "title": "node-sass npm registry deprecation message",
          "url": "https://registry.npmjs.org/node-sass/latest",
          "accessedAt": "2026-12-06"
        }
      ],
      "reviewedAt": "2026-12-06",
      "confidence": "tentative",
      "replacements": [
        {
          "purl": "pkg:npm/sass",
          "name": "sass",
          "kind": "successor"
        }
      ],
      "migration": {
        "constraints": [
          "Preserve Sass include paths, importer behavior, output style, source maps, and generated CSS expected by the build."
        ],
        "steps": [
          {
            "id": "replace-sass-dependency",
            "title": "Replace Node Sass",
            "instructions": "Remove node-sass and add the maintained sass package in the same dependency section.",
            "targets": "declaration"
          },
          {
            "id": "update-sass-calls",
            "title": "Update compiler usages",
            "instructions": "Migrate render and renderSync imports and options to the supported Sass interface used by the project.",
            "targets": "usages"
          },
          {
            "id": "compare-css-output",
            "title": "Compare compiled output",
            "instructions": "Review generated CSS and source maps for behaviorally relevant differences.",
            "targets": "all"
          }
        ],
        "verification": [
          {
            "command": "npm run test --if-present",
            "purpose": "Run stylesheet and repository tests when defined."
          },
          {
            "command": "npm run build --if-present",
            "purpose": "Compile the project and its stylesheets with Sass."
          }
        ]
      }
    },
    {
      "ruleId": "npm.package.node-sass.deprecated",
      "event": "deprecated",
      "date": "2024-07-24",
      "daysLeft": null,
      "replacement": "sass",
      "sources": [
        {
          "title": "node-sass package deprecation notice",
          "url": "https://www.npmjs.com/package/node-sass",
          "accessedAt": "2026-12-05",
          "archiveUrl": "https://web.archive.org/web/20260323153635/https://www.npmjs.com/package/node-sass",
          "archivedAt": "2026-03-23"
        },
        {
          "title": "node-sass registry metadata",
          "url": "https://registry.npmjs.org/node-sass",
          "accessedAt": "2026-12-05",
          "archiveUrl": "https://web.archive.org/web/20261030000000/https://registry.npmjs.org/node-sass",
          "archivedAt": "2026-10-30"
        },
        {
          "title": "Sass announcement of Node Sass retirement and npm deprecation",
          "url": "https://sass-lang.com/blog/node-sass-is-end-of-life/",
          "accessedAt": "2026-12-05",
          "archiveUrl": "https://raw.githubusercontent.com/sass/sass-site/d3aabb9a8f54d644eca076c71efc4fe53ace1e34/source/blog/041-node-sass-is-end-of-life.md",
          "archivedAt": "2024-07-24"
        }
      ],
      "reviewedAt": "2026-12-05",
      "confidence": "tentative",
      "replacements": [
        {
          "purl": "pkg:npm/sass",
          "name": "sass",
          "kind": "successor"
        }
      ],
      "migration": {
        "constraints": [
          "Preserve Sass include paths, importer behavior, output style, source maps, and generated CSS expected by the build."
        ],
        "steps": [
          {
            "id": "replace-sass-dependency",
            "title": "Replace Node Sass",
            "instructions": "Remove node-sass and add the maintained sass package in the same dependency section.",
            "targets": "declaration"
          },
          {
            "id": "update-sass-calls",
            "title": "Update compiler usages",
            "instructions": "Migrate render and renderSync imports and options to the supported Sass interface used by the project.",
            "targets": "usages"
          },
          {
            "id": "compare-css-output",
            "title": "Compare compiled output",
            "instructions": "Review generated CSS and source maps for behaviorally relevant differences.",
            "targets": "all"
          }
        ],
        "verification": [
          {
            "command": "npm run test --if-present",
            "purpose": "Run stylesheet and repository tests when defined."
          },
          {
            "command": "npm run build --if-present",
            "purpose": "Compile the project and its stylesheets with Sass."
          }
        ]
      }
    }
  ],
  "version": "9.0.0"
}
```

## Streaming iterables

`checkAll` accepts any `Iterable<CheckAllItem>`. Arrays use an indexed fast path with a pre-sized output array; generators, `Set`s, and other iterables stream in a single pass without building a second intermediate list first:

```ts
import { checkAll } from "@velella/ebb";
import { isCheckAllError } from "@velella/ebb/errors";

function* itemsFromLockfile() {
  yield { purl: "pkg:npm/express", version: "4.21.0" };
  yield { purl: "pkg:npm/node-sass", version: "9.0.0" };
  yield { purl: "pkg:npm/request", version: "2.88.2" };
}

const { results, summary } = checkAll(itemsFromLockfile());

console.log(
  JSON.stringify({
    statuses: results.map((entry) => (isCheckAllError(entry) ? entry.code : entry.status)),
    total: summary.total,
  }),
);
```

Output:

```json
{"statuses":["ok","end-of-life","deprecated"],"total":3}
```

## API and types

[`src/check-all.ts`](https://github.com/velella-sh/ebb/blob/main/src/check-all.ts) exports:

| Symbol | Role |
| --- | --- |
| `checkAll(items)` | Evaluates `Iterable<CheckAllItem>` synchronously and returns `CheckAllResult`. |
| `CheckAllItem` | `{ readonly purl: string; readonly version: string }` — PURL, [CPE 2.3 identifier](identifiers.md#cpe-23-input), or product name, plus required version string. |
| `CheckAllResult` | `{ results: CheckAllEntry[]; summary: CheckAllSummary }` |
| `CheckAllEntry` | `CheckResult \| CheckAllError` |
| `isCheckAllError(entry)` | Type guard narrowing a `CheckAllEntry` to `CheckAllError` (`entry.status === "error"`). |
| `CheckAllSummary` | `{ total, byStatus, byEvent, errors }` |
| `CheckAllError` | `{ readonly status: "error"; readonly index: number; readonly code: CheckAllErrorCode; readonly message: string }` |
| `CheckAllErrorCode` | Reason code recorded when judging an individual item fails. |

### `CheckAllItem` requirements

Every item needs both `purl` and `version`. Even when a PURL from CycloneDX or SPDX already includes `@version` (`pkg:npm/request@2.88.2`), `checkAll` still evaluates against `item.version` (`"2.88.2"`). If a component has no version, `item.version` is empty and produces an `"invalid-version"` error entry at that index rather than guessing from the PURL.

### `CheckAllErrorCode` values

| Code | When emitted |
| --- | --- |
| `"invalid-purl"` | `purl` starts with `pkg:` but is malformed (`PurlError` / `EbbError`). |
| `"invalid-version"` | `version` is empty/whitespace or invalid for the matched rule's version scheme (`VersError`). |
| `"unknown-product"` | Bare product name (without `pkg:`) does not match any product in the active rules (`CheckError`). |
| `"ambiguous-product"` | Bare product name ties across multiple ecosystems or packages (`CheckError`); pass a full `pkg:` PURL instead. |
| `"invalid-data-version"` | Active data configuration pins an invalid data version (`EbbError`). |
| `"invalid-date"` | Query supplied an invalid ISO date (`EbbError`). |
| `"package-file-not-found"` | Required bundled package file could not be located (`EbbError`). |
| `"rule-not-found"` | No registered lifecycle rule with the requested id exists (`EbbError`). |
| `"internal"` | Unexpected internal error encountered while processing the item (`EbbError`). |
| `"data-unavailable"` | Configured data bundle could not be loaded (`EbbError`). |
| `"data-update-failed"` | Active data source failed verification or loading (`EbbError`). |
| `"offline"` | Ebb is configured in offline mode (`EBB_OFFLINE=1`). |
| `"no-network"` | Outbound network attempt failed due to unreachable network connection. |
| `"dns-failure"` | DNS resolution failed during network operation. |
| `"proxy-error"` | Proxy connection or authentication failed. |
| `"rate-limited"` | Remote rate limit (HTTP 429) was encountered. |
| `"cache-read-only"` | Cache directory is read-only and cannot be written to. |
| `"check-failed"` | Fallback when checking an item throws any other error. |
