---
title: "Result model"
description: "Field-by-field reference, JSON Schema v1, stability tags, and lookupProduct compatibility for Ebb's result model."
layout: doc
permalink: /result-model/
---

Checking a known version and converting with [`fromLookupProduct`](https://github.com/velella-sh/ebb/blob/main/src/result-compat.ts) both return a `CheckResult` conforming to [`schemas/result.v1.schema.json`](https://github.com/velella-sh/ebb/blob/main/schemas/result.v1.schema.json) (JSON Schema draft `2020-12`). A call without an explicit or embedded version instead returns a [`VersionlessCheckResult`](TYPES.md#versionlesscheckresult), whose `version` is `null`. This form is a library response separate from the versioned JSON result. Types live in [`src/result.ts`](https://github.com/velella-sh/ebb/blob/main/src/result.ts), [`src/check.ts`](https://github.com/velella-sh/ebb/blob/main/src/check.ts), and [`src/domain.ts`](https://github.com/velella-sh/ebb/blob/main/src/domain.ts).

The four legacy type aliases are `Result` → `CheckResult`, `ResultMatch` → `CheckMatch`, `ResultEvent` → `CheckEvent`, and `ResultStatus` → `CheckStatus`.

Stability tags on `CheckResult` and `CheckMatch` match the JSDoc annotations in `src/result.ts`:
- `@stable`: additive-only contract through 1.0; field name and meaning will not change incompatibly.
- `@experimental`: evolving behavior; field name, optionality, or semantics are not promised and may change before 1.0.

## `check` → `CheckResult`

| Field | Type | Stability | Meaning |
| --- | --- | --- | --- |
| `schemaVersion` | `1` | `@stable` | Fixed version number of this result model (`RESULT_SCHEMA_VERSION`). |
| `status` | `"ok" \| "deprecated" \| "unsupported" \| "end-of-life" \| "removed" \| "scheduled" \| "no-data"` | `@stable` | Primary verdict. With no matching rule, `"ok"` for a known component outside the older-line rule and `"no-data"` for one with no rules, a version before the oldest finished line (`reason: "before-oldest-line"`) or a line the vendor says nothing about (`reason: "support-not-stated"`); otherwise the most serious matching event (short names; see mapping below). |
| `matches` | `CheckMatch[]` | `@stable` | Every matching rule, ordered by event seriousness then earliest date. Empty when `status` is `"ok"` or `"no-data"`. |
| `version` | `string` | `@stable` | The version argument exactly as passed to `check` (not normalised). |
| `asOf` | `string` (optional) | `@experimental` | The day `daysLeft` is measured from (`YYYY-MM-DD`), when supplied. Omitted for the two-argument call. |
| `extendedSupportUntil` | `string` (optional) | `@experimental` | Date (`YYYY-MM-DD`) when extended or commercial support ends, when the component has extended support. |
| `coverage` | `"none"` (optional) | `@experimental` | `"none"` when no rule is known for the component identity at any version, so `status` is `"no-data"`, which is not evidence of support. Omitted when the component has rules. |
| `reason` | `"before-oldest-line" \| "support-not-stated"` (optional) | `@experimental` | Machine-readable reason for a `"no-data"` answer: the version sorts before the oldest finished release line, or the vendor's recorded support statement says nothing about it. No deadline is synthesized. |
| `supportStatement` | `{ url, accessedAt }` (optional) | `@experimental` | The vendor page a support statement was read from, when it decided the answer. |
| `unmaintainedEvidence` | `UnmaintainedEvidence[]` (optional) | `@experimental` | Source-backed maintenance observations for this package. |
| `runtimeSupport` | `RuntimeSupport` (optional) | `@experimental` | Latest release and runtime sources on the observation day. |
| `lineState` | `ReleaseLineState` (optional) | `@experimental` | Activity of the version's [release line](spec/line-states.md) from `options.lineStates`. It never changes `status`. |
| `runtimeStatus` | `string` (optional) | `@experimental` | Whether a declared runtime line was still supported. |
| `stranded` | `true` (optional) | `@experimental` | Every admitted runtime line had reached end of life. |
| `supportContext` | `SupportContextReport` (optional) | `@experimental` | Independent upstream, distribution, managed-service and commercial coverage for the requested deployment context. |

### `CheckMatch`

| Field | Type | Stability | Meaning |
| --- | --- | --- | --- |
| `unpatchedAfterEol` | object (optional) | `@experimental` | OSV count, observation date, attribution and advisory links for this release line. |
| `ruleId` | `string` | `@stable` | Id of the matching registry rule. |
| `matchedVia` | `"alias"` (optional) | `@stable` | A reviewed canonical PURL resolved to the stored rule identity. |
| `event` | `"deprecated" \| "unsupported" \| "end-of-life" \| "removed" \| "scheduled"` | `@stable` | Lifecycle event on that rule, in `check`'s short form. |
| `date` | `string \| null` | `@stable` | Deadline from the rule (`YYYY-MM-DD`), or `null` when the rule has no deadline. When `datePrecision` is `"month"`, this is the last day of that month so `daysLeft` stays usable. |
| `datePrecision` | `"day" \| "month"` (optional) | `@experimental` | Vendor announcement precision. `"month"` when the rule carries `x-*.endOfLifeMonth`; omit for day-precision or undated rules. |
| `daysLeft` | `number \| null` | `@experimental` | Whole UTC days from `asOf` until `date`; `null` when past, undated, or `asOf` is omitted. |
| `replacement` | `string \| null` | `@stable` | Suggested replacement from the rule, or `null` when none. |
| `replacements` | `ReplacementItem[]` (optional) | `@experimental` | Structured replacement candidates from the rule, when specified. |
| `noSuccessor` | `NoSuccessor` (optional) | `@experimental` | The recorded reason and source for an absent successor. |
| `migration` | `MigrationGuidance` (optional) | `@experimental` | Constraints, ordered steps and verification commands supplied by the rule. |
| `requires` | `ReplacementRequirements` (optional) | `@experimental` | Minimum runtime versions for the replacement. |
| `sources` | `EvidenceSource[]` | `@stable` | Authoritative evidence pages the rule cites. |
| `reviewedAt` | `string` | `@stable` | Date (`YYYY-MM-DD`) the rule was last checked against its sources. |
| `confidence` | `"confirmed" \| "likely" \| "tentative"` (optional) | `@stable` | Confidence level of the rule match. |
| `consequences` | `MatchConsequences` (optional) | `@experimental` | Evidence-linked operation milestones and resulting operation states. |

## Maintenance evidence

A result can contain `unmaintainedEvidence` even when `matches` is empty and `status` is `"ok"`. Entries retain the observation day, confidence and source. `publication-inactive` also includes the last publication day and the threshold in days. When supplied, `asOf` hides later observations. [Signal meanings and source coverage](/unmaintained-evidence/).

## Shared: `EvidenceSource`

Defined in `src/domain.ts` and used by both `CheckMatch.sources` and `LookupFinding.sources`.

| Field | Type | Meaning |
| --- | --- | --- |
| `title` | `string` | Name of the evidence page. |
| `url` | `string` | URL of that page (`https://`). |
| `accessedAt` | `string` (optional) | Day the page was reviewed (`YYYY-MM-DD`). |
| `archiveUrl` | `string` (optional) | Archived snapshot URL (`https://`). |
| `archivedAt` | `string` (optional) | Day the snapshot was recorded (`YYYY-MM-DD`). |
| `pointer` | `string` (optional) | JSON pointer (RFC 6901) to the deadline in a structured JSON source. |

## Complete examples

Scheduled release line with an explicit `asOf` day (`check("node", "22.12.0", "2026-04-01")`):

<!-- example: output result.v1.schema.json -->
```json
{
  "schemaVersion": 1,
  "status": "scheduled",
  "matches": [
    {
      "ruleId": "nodejs.runtime.eol-22",
      "event": "scheduled",
      "date": "2027-04-30",
      "daysLeft": 394,
      "replacement": "Node.js 24 LTS or later",
      "sources": [
        {
          "title": "Node.js Release Working Group schedule",
          "url": "https://github.com/nodejs/Release/blob/main/schedule.json",
          "accessedAt": "2026-10-24"
        }
      ],
      "reviewedAt": "2026-10-24"
    }
  ],
  "version": "22.12.0",
  "asOf": "2026-04-01"
}
```

Known component with no rule for the version (`check("pkg:github/nodejs/node", "24.0.0")`) is `not-affected` in the [status contract](#status-contract):

<!-- example: output result.v1.schema.json -->
```json
{
  "schemaVersion": 1,
  "status": "ok",
  "matches": [],
  "version": "24.0.0"
}
```

Unknown component (`check("pkg:npm/this-package-is-not-in-ebb", "1.2.3")`) is `status: "no-data"` with `coverage: "none"`:

<!-- example: output result.v1.schema.json -->
```json
{
  "schemaVersion": 1,
  "status": "no-data",
  "matches": [],
  "version": "1.2.3",
  "coverage": "none"
}
```

## Status contract

`check()` returns one of seven `status` values. This set is frozen: a value is never renamed, and a meaning changes only after a release that announces it. [ELF-MATCH-07](https://velella.sh/ebb/spec/matching/#elf-match-07) defines the three outcomes a consumer reports, and [ELF-MATCH-08](https://velella.sh/ebb/spec/matching/#elf-match-08) adds the `before-oldest-line` reason for a version before a component's oldest finished release line.

| Outcome | `status` | `matches` | `coverage` | `reason` | Message to show |
| --- | --- | --- | --- | --- | --- |
| `affected` | `deprecated`, `unsupported`, `end-of-life`, `removed` or `scheduled` | One or more | Omitted | Omitted | The status and the matching rules' events and dates. |
| `not-affected` | `ok` | Empty | Omitted | Omitted | The component has rules and none matches this version. This is not a statement of support. |
| `no-data` | `no-data` | Empty | `"none"` | Omitted | Ebb has no rules for this component. This is not evidence of support. |
| `no-data` (older line) | `no-data` | Empty | Omitted | `"before-oldest-line"` | The version is older than every finished line Ebb knows for this component. No deadline is invented. |

Without a version, `check()` also returns `"version-dependent"` when a version is needed to decide. That status belongs to the `VersionlessCheckResult` library response, not to the JSON result.

**Announcement.** Release 0.2.4 added `coverage` and announced that a component with no rules would return `status: "no-data"`. It now does: code that treats `status !== "ok"` as a finding must also exclude `"no-data"`. The CLI [exits 0](https://github.com/velella-sh/ebb/blob/main/records/decisions/0013-no-data-exit-code.md) for it.

## Field reference: `CheckResult`

### `schemaVersion`

- **Stability:** `@stable`
- **Type:** integer constant `1` (`RESULT_SCHEMA_VERSION`, required)
- **Meaning:** Identifies schema `v1` of the result payload. New fields in `v1` are additive only; `schemaVersion` is never bumped without an accepted decision record.

Example:

```json
1
```

### `status`

- **Stability:** `@stable`
- **Type:** `"ok" | "deprecated" | "unsupported" | "end-of-life" | "removed" | "scheduled" | "no-data"` (required)
- **Meaning:** Primary verdict for the checked version. `"ok"` or `"no-data"` if and only if `matches` is empty (`"no-data"` when the component has no rules); otherwise equals the `event` of the first element in `matches` (most serious event according to `lifecycleEventPrecedence`: `end-of-life`, `removed`, `unsupported`, `deprecated`, `scheduled`).

Example:

```json
"scheduled"
```

### `matches`

- **Stability:** `@stable`
- **Type:** `CheckMatch[]` (required)
- **Meaning:** Every active rule whose version range contains the input `version`, ordered by event seriousness first and earliest `date` second (undated rules sort after dated ones; ties preserve registry rule order). Empty (`[]`) when `status` is `"ok"` or `"no-data"`.

Example:

<!-- example: output result.v1.schema.json#/properties/matches -->
```json
[
  {
    "ruleId": "osv.npm.request",
    "event": "deprecated",
    "date": null,
    "daysLeft": null,
    "replacement": null,
    "sources": [
      {
        "title": "GHSA-p8p7-x288-28g6",
        "url": "https://osv.dev/vulnerability/GHSA-p8p7-x288-28g6",
        "accessedAt": "2026-10-27"
      }
    ],
    "reviewedAt": "2026-10-27"
  }
]
```

### `version`

- **Stability:** `@stable`
- **Type:** non-empty `string` containing non-whitespace characters (required)
- **Meaning:** The `version` string exactly as supplied by the caller, without stripping whitespace, leading `v`, or build metadata (`+...`), even when matching normalises those before testing `vers` ranges. Maven keeps `+` suffixes for comparison.

Example:

```json
"22.12.0"
```

### `asOf`

- **Stability:** `@experimental` (do not rely on this field name or shape as frozen before 1.0)
- **Type:** `YYYY-MM-DD` `string` (optional)
- **Meaning:** Present today when the caller passes `{ asOf }` to `check` or an explicit day to `fromLookupProduct`, and omitted in the two-argument call. Never read from a system clock. Because `asOf` is `@experimental`, whether it remains optional on `CheckResult`, changes name, or moves into another structure is not guaranteed across pre-1.0 releases.

Example:

```json
"2026-04-01"
```

### `lineState`

- **Stability:** `@experimental`
- **Type:** `ReleaseLineState` (optional)
- **Meaning:** Activity of the version's [release line](spec/line-states.md), present when line states were supplied through `CheckOptions.lineStates` or `ebb check --lines` and they cover the version. A `quiet` line is not end of life, and the state never changes `status`.

Example:

```json
{
  "purl": "pkg:npm/request",
  "line": "2",
  "state": "quiet",
  "date": "2020-02-11",
  "url": "https://www.npmjs.com/package/request/v/2.88.2",
  "observed": "2026-12-20"
}
```

### `extendedSupportUntil`

- **Stability:** `@experimental`
- **Type:** `YYYY-MM-DD` `string` (optional)
- **Meaning:** Calendar date when paid, commercial, or extended security maintenance (ESM / ELS / ELTS) ends. Present when the component matches a rule with `event: "end-of-extended-support"`, and omitted otherwise. While standard support has lapsed but extended support remains active, `status` is reported as `"unsupported"`; once `extendedSupportUntil` has passed, `status` advances to `"end-of-life"`.

Example:

```json
"2029-06-30"
```

### `supportContext`

- **Stability:** `@experimental`
- **Type:** `SupportContextReport` (optional)
- **Meaning:** Present when a support context is supplied through `CheckOptions.context` or PURL qualifiers and the component version resolves. Each layer reports upstream, distribution, managed-service and commercial coverage separately with evidence, conditions and build-scoped fixes. Omitting entitlement never activates paid support. See the [support-context contract](https://velella.sh/ebb/spec/support-context/).

<!-- example: output support-context.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.support-context.v1",
  "query": {
    "purl": "pkg:deb/ubuntu/openssl",
    "version": "3.0.2-0ubuntu1.18",
    "asOf": "2026-12-22",
    "context": {
      "distribution": "ubuntu",
      "release": "22.04",
      "stream": "server",
      "provider": "ubuntu-pro",
      "plan": "esm-infra",
      "build": "3.0.2-0ubuntu1.18",
      "repository": "ubuntu-security",
      "architecture": "amd64",
      "entitlement": "unknown"
    }
  },
  "snapshot": {
    "source": "bundled",
    "version": "0.2.10",
    "contentDigest": null
  },
  "layers": [
    {
      "layer": "upstream",
      "status": "end-of-life",
      "conditions": [
        "OpenSSL 3.0 LTS upstream support ended on 2026-09-07; later builds on this line are past upstream end of life."
      ],
      "sources": [
        {
          "title": "OpenSSL release strategy",
          "url": "https://openssl-library.org/policies/releasestrat.html",
          "accessedAt": "2026-12-22"
        },
        {
          "title": "OpenSSL README",
          "url": "https://raw.githubusercontent.com/openssl/openssl/master/README.md",
          "accessedAt": "2026-12-22"
        }
      ],
      "claims": ["distro.ubuntu.openssl.upstream-3.0.end-of-life"]
    },
    {
      "layer": "distribution",
      "status": "supported",
      "conditions": ["Ubuntu 22.04 standard security support for the openssl package lasts through 2027-06-01."],
      "sources": [
        {
          "title": "Ubuntu release cycle",
          "url": "https://ubuntu.com/about/release-cycle",
          "accessedAt": "2026-12-22"
        },
        {
          "title": "Ubuntu release dates and support windows (distro-info-data)",
          "url": "https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv",
          "accessedAt": "2026-12-22"
        },
        {
          "title": "Ubuntu Security Notice USN-6986-1",
          "url": "https://ubuntu.com/security/notices/USN-6986-1",
          "accessedAt": "2026-12-22"
        }
      ],
      "claims": ["distro.ubuntu.openssl.jammy-standard-support", "distro.ubuntu.openssl.jammy-usn-6986-1"],
      "fixes": [
        {
          "id": "distro.ubuntu.openssl.jammy-usn-6986-1",
          "layer": "distribution",
          "build": "3.0.2-0ubuntu1.18",
          "advisory": {
            "id": "USN-6986-1",
            "url": "https://ubuntu.com/security/notices/USN-6986-1"
          },
          "conditions": ["The installed package build matches 3.0.2-0ubuntu1.18, the USN-6986-1 fixed build."],
          "sources": [
            {
              "title": "Ubuntu Security Notice USN-6986-1",
              "url": "https://ubuntu.com/security/notices/USN-6986-1",
              "accessedAt": "2026-12-22"
            }
          ]
        }
      ]
    },
    {
      "layer": "managed-service",
      "status": "unknown",
      "conditions": [
        "Ubuntu Pro ESM covers this installed openssl build through 2032-04-21 when the subscription is active.",
        "Entitlement is unknown; paid support coverage was not activated."
      ],
      "sources": [
        {
          "title": "Ubuntu Pro Extended Security Maintenance",
          "url": "https://ubuntu.com/security/esm",
          "accessedAt": "2026-12-22"
        },
        {
          "title": "Ubuntu release dates and support windows (distro-info-data)",
          "url": "https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv",
          "accessedAt": "2026-12-22"
        }
      ],
      "claims": ["distro.ubuntu.openssl.jammy-esm-infra"]
    },
    {
      "layer": "commercial",
      "status": "unknown",
      "conditions": [],
      "sources": [],
      "claims": []
    }
  ]
}
```

### `coverage`

- **Stability:** `@experimental`
- **Type:** `"none"` (optional)
- **Meaning:** Present only when `status` is `"no-data"`: no rule is known for the component identity at any version. Omitted for a known component, whether or not a rule matches this version.

Example:

```json
"none"
```

### `reason`

- **Stability:** `@experimental`
- **Type:** `"before-oldest-line" | "support-not-stated"` (optional)
- **Meaning:** Present when `status` is `"no-data"` for a known component. `"before-oldest-line"`: the version sorts before the oldest finished release line ([ELF-MATCH-08](https://velella.sh/ebb/spec/matching/#elf-match-08)). `"support-not-stated"`: the vendor's recorded support statement says nothing about this line. The matches stay empty and no deadline is synthesized.

Example:

```json
"before-oldest-line"
```

### `supportStatement`

- **Stability:** `@experimental`
- **Type:** `{ url: string; accessedAt: string }` (optional)
- **Meaning:** The vendor page Ebb read and the UTC day it read it. Present on `ok` and `no-data` answers that a support statement decided, such as GHC, R, Zig, Julia, Unity, Unreal Engine, WordPress and Magento Open Source lines with no end date.

Example:

```json
{ "url": "https://ziglang.org/download/", "accessedAt": "2026-12-29" }
```

### `runtimeSupport`

This `@experimental` observation describes the latest package release, even when checking an
older version. The registry source dates the snapshot. When a declaration permits a verdict,
`history` cites the release inventory and `lines` lists the exact runtime versions and lifecycle
sources used. [Runtime evidence](/runtime-support/#latest-release-and-end-of-life-runtimes)

```json
{
  "purl": "pkg:pypi/nose",
  "latest": "1.3.7",
  "runtime": "pkg:github/python/cpython",
  "source": { "url": "https://pypi.org/pypi/nose/json", "accessedAt": "2026-12-20" }
}
```

### `runtimeStatus`

This `@experimental` field is `compatible` for a supported witness, `stranded` for complete
end-of-life coverage, or `no-data` when the declaration or evidence is insufficient.
Queries before the observation omit all three runtime fields.

```json
"no-data"
```

### `stranded`

This `@experimental` flag appears only for a stranded latest release. It leaves `status` and
`matches` unchanged.

```json
true
```

### `unmaintainedEvidence`

- **Stability:** `@experimental`
- **Meaning:** Source-backed maintenance observations available by the query date, including the confidence and the source for each one.

```json
[
  {
    "kind": "publication-inactive",
    "confidence": "low",
    "observedAt": "2026-12-20",
    "source": {
      "title": "PyPI Simple API project status and uploads",
      "url": "https://pypi.org/simple/peppercorn/",
      "accessedAt": "2026-12-20"
    },
    "lastPublishedAt": "2018-08-24",
    "thresholdDays": 730
  }
]
```

## Field reference: `CheckMatch`

### `ruleId`

- **Stability:** `@stable`
- **Type:** `string` matching `^[a-z0-9]+(?:[.-][a-z0-9]+)*$` (required)
- **Meaning:** Identifier of the matched rule in `registry/*.json` (for example `"nodejs.runtime.eol-22"` or `"npm.package.request.deprecated"`).

Example:

```json
"nodejs.runtime.eol-22"
```

### `matchedVia`

- **Stability:** `@stable`
- **Type:** `"alias"` (optional)
- **Meaning:** The requested PURL reached this rule through the [reviewed alias table](https://velella.sh/ebb/identifiers/). Direct matches omit this field.

```json
"alias"
```

### `event`

- **Stability:** `@stable`
- **Type:** `"deprecated" | "unsupported" | "end-of-life" | "removed" | "scheduled"` (required)
- **Meaning:** Lifecycle event recorded on the matching rule, expressed in the result model's short enum (mapping `"end-of-support"` to `"unsupported"` and `"scheduled-end-of-life"` to `"scheduled"`). Status and event values are never renamed.

Example:

```json
"deprecated"
```

### `date`

- **Stability:** `@stable`
- **Type:** `YYYY-MM-DD` `string | null` (required)
- **Meaning:** Announced lifecycle deadline from the rule, or `null` when the rule carries no deadline date. When `datePrecision` is `"month"`, this is the last calendar day of that month so `daysLeft` stays usable; display the announced month as `YYYY-MM`.

Example:

```json
"2027-04-30"
```

### `unpatchedAfterEol`

This optional `@experimental` object reports [advisories after end of support](/unpatched-after-eol/). Ebb matches the package observation to the rule ID, PURL, event, version range and deadline. The observation ships separately from the signed lifecycle data and does not affect the verdict. An earlier `asOf` or unknown coverage omits the field.

A measured zero has an empty list, as in this illustrative response.

```json
{
  "count": 0,
  "observedAt": "2026-12-20",
  "source": "Go Vulnerability Database via OSV",
  "advisories": []
}
```

Each entry in `advisories` contains the OSV `id` and its primary `url`.

### `datePrecision`

- **Stability:** `@experimental` (do not treat this behavior as promised before 1.0)
- **Type:** `"day" | "month"` (optional)
- **Meaning:** Precision of the vendor-announced end date. `"month"` when the matching rule carries `x-*.endOfLifeMonth` (for example Python 3.11–3.15). Omitted for day-precision or undated rules.

Example:

```json
"month"
```

### `daysLeft`

- **Stability:** `@experimental` (do not treat this behavior as promised before 1.0)
- **Type:** positive `integer` (`>= 1`) or `null` (required in v1 JSON, value semantics are experimental)
- **Meaning:** Currently reports whole UTC calendar days from `asOf` until `date` when `asOf` is provided and `date` is strictly after `asOf`, and `null` otherwise (past, same-day, undated, or two-argument no-`asOf` calls). Because `daysLeft` is `@experimental`, its name, nullability, whether past deadlines report negative counts, and which events populate it are not promised before 1.0.

Example:

```json
394
```

### `replacement`

- **Stability:** `@stable`
- **Type:** non-empty `string | null` (required)
- **Meaning:** Verified replacement guidance from the rule when present, or `null` when the rule does not specify a replacement.

Example:

```json
"Node.js 24 LTS or later"
```

### `replacements`

- **Stability:** `@experimental` (do not treat this behavior as promised before 1.0)
- **Type:** array of `ReplacementItem` objects (optional)
- **Meaning:** Structured replacement candidates pointing to successor, alternative, or upgrade packages or runtimes.

Example:

<!-- example: output result.v1.schema.json#/$defs/match/properties/replacements -->
```json
[
  {
    "purl": "pkg:npm/undici",
    "name": "undici",
    "kind": "alternative",
    "note": "Modern HTTP/1.1 client for Node.js"
  }
]
```

### `noSuccessor`

The recorded reason and source for an absent successor. Optional, `@experimental`.

<!-- example: output result.v1.schema.json#/$defs/match/properties/noSuccessor -->

```json
{
  "reason": "vendor-names-none",
  "source": "https://registry.npmjs.org/abab"
}
```

### `migration`

Constraints, ordered steps and verification commands supplied by the rule. Optional, `@experimental`.

<!-- example: output result.v1.schema.json#/$defs/match/properties/migration -->

```json
{
  "constraints": [
    "Node.js 18 or later"
  ],
  "steps": [
    {
      "id": "imports",
      "title": "Update imports",
      "instructions": "Import the replacement package.",
      "targets": "usages"
    }
  ],
  "verification": [
    {
      "command": "npm test",
      "purpose": "Check the updated imports."
    }
  ]
}
```

### `requires`

Minimum runtime versions for the replacement. Optional, `@experimental`.

<!-- example: output result.v1.schema.json#/$defs/match/properties/requires -->

```json
{
  "node": "18.0.0"
}
```

### `consequences`

Optional `@experimental` milestones and operation states evaluated at the query date. The object has `milestones` and `operations` arrays; each operation links its evidence milestone ids.

<!-- example: output result.v1.schema.json#/$defs/match/properties/consequences -->

```json
{
  "milestones": [
    {
      "id": "example:deprecation",
      "ruleId": "example",
      "event": "deprecation",
      "operation": "use",
      "scope": "runtime",
      "date": "2027-05-30",
      "datePrecision": "day",
      "projection": "documented",
      "source": {
        "title": "Example policy",
        "url": "https://example.test/policy",
        "pointer": "/support/deprecation",
        "accessedAt": "2026-12-22"
      }
    }
  ],
  "operations": [
    {
      "operation": "use",
      "scope": "runtime",
      "status": "deprecated",
      "evidence": ["example:deprecation"],
      "reason": "deprecation applies on 2027-05-30 (example:deprecation)."
    }
  ]
}
```

### `sources`

- **Stability:** `@stable`
- **Type:** non-empty array of `EvidenceSource` objects (`minItems: 1`, required)
- **Meaning:** Authoritative external pages (release schedules, package deprecations, official advisories) backing the rule's lifecycle claim.

Example:

<!-- example: output result.v1.schema.json#/$defs/match/properties/sources -->
```json
[
  {
    "title": "request package deprecation notice",
    "url": "https://www.npmjs.com/package/request",
    "accessedAt": "2026-10-13"
  }
]
```

### `reviewedAt`

- **Stability:** `@stable`
- **Type:** `YYYY-MM-DD` `string` (required)
- **Meaning:** Date the matched rule was last checked against its cited sources (`rule.provenance.reviewedAt`). Carried directly on each match so callers can check evidence freshness without consulting separate files.

Example:

```json
"2026-10-24"
```

### `confidence`

- **Stability:** `@stable`
- **Type:** `"confirmed" | "likely" | "tentative"` (optional)
- **Meaning:** Confidence level of the rule match, indicating publisher authority, cadence derivation, or known uncertainty.

Example:

```json
"confirmed"
```

## Field reference: `EvidenceSource`

Each entry in `CheckMatch.sources` matches `$defs.source` in `schemas/result.v1.schema.json`.

### `title`

- **Type:** non-empty `string` (required)
- **Meaning:** Human-readable title of the authoritative source document or notice.

Example:

```json
"Node.js Release Working Group schedule"
```

### `url`

- **Type:** `https://` URL `string` (required)
- **Meaning:** HTTPS link to the authoritative source page.

Example:

```json
"https://github.com/nodejs/Release/blob/main/schedule.json"
```

### `accessedAt`

- **Type:** `YYYY-MM-DD` `string` (optional)
- **Meaning:** Calendar day that source page was fetched or checked when recording provenance, when supplied by the registry rule. Distinct from `reviewedAt` on the rule/match.

Example:

```json
"2026-10-24"
```

### `archiveUrl`

- **Type:** `https://` URL `string` (optional)
- **Meaning:** Archived copy of the evidence page (Wayback Machine or archive.today) preserving the claim.

Example:

```json
"https://web.archive.org/web/20261024000000/https://github.com/nodejs/Release/blob/main/schedule.json"
```

### `archivedAt`

- **Type:** `YYYY-MM-DD` `string` (optional)
- **Meaning:** Calendar day the archive snapshot was recorded or captured.

Example:

```json
"2026-10-24"
```

### `pointer`

- **Type:** RFC 6901 JSON pointer `string` (optional)
- **Meaning:** JSON pointer to the specific property in a structured JSON source holding the deadline date.

Example:

```json
"/v20/end"
```

## Status name mapping

`check` shortens two registry events; `lookupProduct` keeps the registry names and uses `"supported"` / `"ok"` differently for "nothing matched":

| Registry / `lookupProduct` status | `check` / `CheckResult` status |
| --- | --- |
| `"supported"` (no match) | `"ok"` (no match) |
| `"deprecated"` | `"deprecated"` |
| `"end-of-support"` | `"unsupported"` |
| `"end-of-life"` | `"end-of-life"` |
| `"removed"` | `"removed"` |
| `"scheduled-end-of-life"` | `"scheduled"` |
| `"end-of-active-support"` | `"scheduled"` |
| `"end-of-extended-support"` | `"scheduled"` |

## Legacy: `lookupProduct` → `LookupResult`

[`lookupProduct`](https://github.com/velella-sh/ebb/blob/main/src/lookup.ts) stays available for existing callers (`schemaVersion: "ebb.lookup.v1"`). Use [`fromLookupProduct(old, asOf?)`](https://github.com/velella-sh/ebb/blob/main/src/result-compat.ts) to convert a versioned `LookupResult` into the v1 `CheckResult` model above.

| Field | Type | Meaning |
| --- | --- | --- |
| `schemaVersion` | `"ebb.lookup.v1"` | Fixed schema id for this legacy result shape. |
| `query` | `{ name: string; version?: string }` | Echo of the caller's arguments. `version` is omitted when the caller did not pass one. |
| `query.name` | `string` | Product name or package URL as given. |
| `query.version` | `string` (optional) | Version as given, when present. |
| `product` | `{ id: string; purl: string; name: string; ecosystems: string[] }` | The resolved product record. |
| `product.id` | `string` | Stable product id. |
| `product.purl` | `string` | Canonical package URL for the product. |
| `product.name` | `string` | Display name. |
| `product.ecosystems` | `string[]` | Ecosystems that product appears in. |
| `version` | `string` (optional) | Version as given; omitted when the caller did not pass one. |
| `status` | `LifecycleEvent \| "supported"` | Primary verdict from findings, or `"supported"` when none match. Uses registry event names (not `CheckResult`'s short forms). |
| `deadline` | `string` (optional) | Earliest deadline among findings that have one; omitted when none do. |
| `replacement` | `string` (optional) | Replacement from the primary finding; omitted when that finding has none. |
| `findings` | `LookupFinding[]` | Matching rules (all product rules when no version; version-filtered otherwise), sorted by deadline then rule id. |

`LifecycleEvent` is `"deprecated" \| "end-of-support" \| "end-of-life" \| "removed" \| "scheduled-end-of-life"`.

### `LookupFinding`

| Field | Type | Meaning |
| --- | --- | --- |
| `ruleId` | `string` | Id of the matching registry rule. |
| `ecosystem` | `string` | Ecosystem the rule belongs to. |
| `event` | `LifecycleEvent` | Lifecycle event on that rule (registry names). |
| `severity` | `"info" \| "low" \| "medium" \| "high" \| "critical"` | How much attention the rule assigns. |
| `title` | `string` | Short rule title. |
| `summary` | `string` | Longer rule summary. |
| `deadline` | `string` (optional) | Rule deadline when present. |
| `replacement` | `string` (optional) | Suggested replacement when present. |
| `affectedVersions` | `string` | The rule's `vers` range string. |
| `sources` | `EvidenceSource[]` | Authoritative evidence pages the rule cites. |
