---
title: The rule object
description: Fields, examples and validation of a lifecycle rule.
layout: doc
permalink: /spec/rule/
---

The [rule v2 JSON Schema](https://github.com/velella-sh/ebb/blob/main/schemas/rule.v2.schema.json) defines the standalone rule shape. The [registry v2 schema](https://github.com/velella-sh/ebb/blob/main/schemas/registry.v2.schema.json) carries rules in a registry. These wire versions are independent of the specification version. Prediction records live in a separate optional profile and leave the rule unchanged. [Prediction profile](https://velella.sh/ebb/spec/predictions/)

### ELF-RULE-01

A producer MUST supply every field marked required. Each field MUST have the type and meaning below. Examples in the table are individual field values, while the complete rule demonstrates how they fit together.

| Field | Type and presence | Meaning | Example |
| --- | --- | --- | --- |
| `id` | Required string | Stable lowercase rule identifier with dot or hyphen separators. | `npm.package.left-pad.deprecated` |
| `ecosystem` | Required slug string | Registry ecosystem. A registry entry uses the ecosystem of its containing registry. | `npm` |
| `purl` | Required string | Canonical, versionless Package URL of the component. | `pkg:npm/left-pad` |
| `vers` | Required string | Affected VERS range, in a scheme consistent with the PURL. | `vers:npm/*` |
| `event` | Required string enum | One [lifecycle event](https://velella.sh/ebb/spec/events/#elf-event-01). | `deprecated` |
| `title` | Required non-empty string | Short label for the event. | `left-pad is deprecated` |
| `summary` | Required non-empty string | Evidence-backed description of the affected lifecycle behavior. | `The package author recommends the built-in String.prototype.padStart method.` |
| `severity` | Required string enum | Report priority, one of `info`, `low`, `medium`, `high` and `critical`. | `medium` |
| `replacement` | Optional non-empty string | Human-readable migration recommendation. | `String.prototype.padStart()` |
| `replacements` | Optional array of objects | Machine-readable replacement targets. | `[{"purl":"pkg:npm/sass","name":"sass","kind":"successor"}]` from `npm.package.node-sass.eol` |
| `requires` | Optional non-empty object | Minimum runtime versions for the proposed replacement. Keys are `node` and `python`, with up to three numeric version parts. | `{"node":"18.0.0"}` from `npm.package.request-promise.deprecated` |
| `deadline` | Calendar date string, required for scheduled end of life and end of active support | Effective date of the [described event](https://velella.sh/ebb/spec/events/#elf-event-01). | `2027-04-30` from `nodejs.runtime.eol-22` |
| `releaseLineDeadlines` | Optional non-empty map | UTC calendar dates keyed by major or major.minor without leading zeroes. Prefer major.minor, then major. Unlisted lines have no known day when this map exists. | `{"3.8":"2024-10-07"}` |
| `endOfLifeMonth` | Optional string | Month precision, YYYY-MM with month 01–12. Display the month while retaining the last calendar day for countdowns. | `"2027-04"` |
| `estimated` | Optional boolean | Marks an estimated vendor date for display. Does not change the verdict or introduce a prediction. | `true` |
| `usageScope` | Optional string | Only `source`, requiring a usage matcher. Exclude the rule from component verdicts. | `"source"` |
| `calendarSequence` | Optional integer | Calendar event revision from 0 through 2147483647. Increase it when changing an existing deadline. | `2` |
| `releaseDate` | Optional calendar date string | Day the vendor's release line started. Omitted when no vendor source states it. See [ELF-RULE-06](#elf-rule-06). | `2025-10-28` from `nodejs.runtime.eol-24` |
| `lts` | Optional boolean, only `true` | The vendor designates the release line as long-term support. Omitted otherwise. See [ELF-RULE-06](#elf-rule-06). | `true` from `nodejs.runtime.eol-24` |
| `singleSource` | Optional object | Reason and note for relying on a sole publisher or an unavailable second source. | `{"reason":"sole-publisher","note":"Only the project publishes its support policy."}` |
| `noDeadline` | Optional object | Reason, cited source URL and day when the vendor's statement was checked. Appears on rules without a deadline. | `{"reason":"vendor-gives-no-date","source":"https://example.org/policy","checkedAt":"2026-12-05"}` |
| `noSuccessor` | Optional object | Reason and cited source URL for a rule with no structured replacement. | `{"reason":"vendor-names-none","source":"https://example.org/policy"}` |
| `confidence` | Optional string enum | Strength of the evidence claim, described in [evidence](https://velella.sh/ebb/spec/evidence/#elf-evidence-04). | `likely` |
| `confidenceNote` | Non-empty string when present, required for tentative claims | Explanation of the confidence level. | `The vendor confirms the line ended but provides no exact day.` |
| `runtimeSupport` | Optional object | Latest release and runtime evidence for this package, independent of the rule’s affected range. | [Latest release runtime support](/runtime-support/#latest-release-and-end-of-life-runtimes) |
| `unmaintainedEvidence` | Optional non-empty array | Source-backed maintenance observations within this rule’s version range. | [Maintenance evidence](/spec/component-data/#maintenance-evidence) |
| `consequences` | Optional non-empty array | Evidence-backed milestone definitions for operations affected by this lifecycle transition. See [lifecycle consequences](https://velella.sh/ebb/spec/lifecycle-consequences/). | `[{"id":"creation-block","event":"creation-block","operation":"create","scope":"function","date":"2027-07-29","datePrecision":"day","projection":"documented","source":{"title":"AWS Lambda runtimes","url":"https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html","pointer":"/supported/nodejs22.x/block-function-create"}}]` |
| `sources` | Required non-empty array | Evidence supporting the claim. | The source in the complete rule below |
| `provenance` | Required object | Verification dates, versioned gate reviewer, results and production method. | The provenance object in the complete rule below |
| `migration` | Optional object | Structured constraints, steps and verification guidance for the affected code or declaration. | The migration example below |
| `usage` | Optional array | Usage-level matchers for an import, call, symbol or configuration key. | `[{"kind":"import","language":"javascript","module":"request"}]` |
| `url` | Optional string, informative | Canonical URL of the rule in a publishing surface. | `https://velella.sh/ebb/api/v1/rules/npm.package.left-pad.deprecated.json` |
| `sourceCheckedAt` | Optional UTC calendar date string, informative | When automated source verification ran. | `2026-11-23` |
| `sourceStatus` | Optional string enum, informative | Result of automated source verification. | `ok` |

`sourceStatus` values are `ok`, `stale`, `changed`, `unreachable`, `blocked`, `unrecorded`, `date-missing`, `date-changed` and `archived-only`.

### ELF-RULE-02

The producer MUST preserve a rule's `id` when correcting its evidence, dates or affected range. A rule's `purl` and `vers` MUST describe the component and range together. An event's severity and date MUST satisfy [event constraints](https://velella.sh/ebb/spec/events/#elf-event-02).

### ELF-RULE-03

Each structured replacement MUST have a versionless `purl`, non-empty `name` and `kind` of `successor`, `alternative` or `upgrade`. An optional `vers` limits the suggested target versions. An optional `note` explains migration context. A `successor` is a replacement relation, with the same v2 shape as the Sass example above.

### ELF-RULE-04

A supplied migration object MUST have non-empty arrays for `constraints`, `steps` and `verification`. A step has `id`, `title`, `instructions` and a `targets` value of `declaration`, `usages` or `all`. Each verification entry has `command` and `purpose` text. This is guidance for a user or integrator.

The matched usage kinds and language sets are specified in the rule schema. An import uses `language` and `module`. A call also names non-empty `targets`. A symbol names its `language`, `symbol` and `shape`, with `module` when applicable. An option shape adds `option` and can supply a zero-based `argument`. A configuration matcher names `language` and `key`, with optional `valueIncludes`.

### ELF-RULE-05

A producer MAY use an object-valued `x-<slug>` field for additional ecosystem data. The value MUST agree with the core fields. A core consumer MUST ignore extension fields it does not recognize. Readers MUST prefer the core fields above when both forms occur. Ebb 0.2.7 retires `x-release-line-deadlines`, `x-*.endOfLifeMonth`, `x-ruby.estimated`, `x-usage.scope` and `x-ical.sequence` in favor of the core fields above. Derive the identities formerly in `x-npm.package`, `x-dart.package` and `x-github-actions.action` from the decoded PURL namespace and name joined with a slash, or the name alone for an unscoped package. Other extension members remain available.

For a core consumer, adding an unrecognized extension leaves the matched rules and their verdict the same as when the extension is absent.

### ELF-RULE-06

A producer MAY record `releaseDate` as the UTC calendar day on which the vendor started the release line the rule describes. A producer MAY record `lts` with the value `true` only when a cited vendor source designates that release line as long-term support. A producer MUST omit `lts` otherwise and MUST NOT write `false`. A producer MUST NOT set `releaseDate` after `deadline`.

A consumer MUST read an absent `releaseDate` as an unknown start day and an absent `lts` as no vendor designation, not as a statement that the line is not long-term support. A consumer MUST ignore both fields when it computes a lifecycle verdict, so rule documents with and without them produce the same verdict.

## Complete rule

This imported Go rule carries the versioned verification trail and a derived confidence level.

```json
{
  "id": "go.module.github.com.azure.go.autorest.autorest.azure.cli.deprecated",
  "ecosystem": "go",
  "purl": "pkg:golang/github.com/azure/go-autorest/autorest/azure/cli",
  "vers": "vers:golang/*",
  "event": "deprecated",
  "title": "github.com/Azure/go-autorest/autorest/azure/cli is deprecated",
  "summary": "The latest github.com/Azure/go-autorest/autorest/azure/cli module declares: \"this module has been deprecated and is no longer supported.\"",
  "severity": "medium",
  "sources": [
    {
      "title": "github.com/Azure/go-autorest/autorest/azure/cli v0.4.7 go.mod",
      "url": "https://proxy.golang.org/github.com/!azure/go-autorest/autorest/azure/cli/@v/v0.4.7.mod",
      "accessedAt": "2026-12-09",
      "archiveUrl": "https://raw.githubusercontent.com/Azure/go-autorest/33e12ab7683c1c236a863ccfbfdd78c626f7fe28/autorest/azure/cli/go.mod",
      "archivedAt": "2025-01-28"
    }
  ],
  "provenance": {
    "observedAt": "2026-12-05",
    "reviewedAt": "2026-12-09",
    "reviewer": "ebb-gates@9",
    "reviewers": [
      "codex-agent"
    ],
    "method": "imported",
    "importer": "go-2",
    "importerVersion": "231f9fcb",
    "checks": [
      {
        "check": "schema",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "rule-cases",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "source-reachable",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "archive-verified",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "claim-on-source",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "purl-canonical",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "range-sane",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "no-conflict",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "no-duplicate",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "successor-valid",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates@9"
      },
      {
        "check": "claim-on-source",
        "result": "pass",
        "at": "2026-12-09",
        "tool": "ebb-gates-authority@9"
      }
    ]
  },
  "confidence": "confirmed",
  "noDeadline": {
    "reason": "vendor-gives-no-date",
    "source": "https://proxy.golang.org/github.com/!azure/go-autorest/autorest/azure/cli/@v/v0.4.7.mod",
    "checkedAt": "2026-12-05"
  },
  "noSuccessor": {
    "reason": "vendor-names-none",
    "source": "https://proxy.golang.org/github.com/!azure/go-autorest/autorest/azure/cli/@v/v0.4.7.mod"
  },
  "singleSource": {
    "reason": "sole-publisher",
    "note": "The module author publishes the applicable directive in go.mod. Go Packages displays upstream module metadata."
  }
}
```

This migration object shows the first step and verification entry on `npm.package.request.deprecated`.

```json
{
  "constraints": [
    "Preserve request method, headers, authentication, redirects, timeouts, retries, proxy behavior, streaming, and response/error semantics used by each call site."
  ],
  "steps": [
    {
      "id": "choose-http-client",
      "title": "Choose the target HTTP client",
      "instructions": "Select native fetch or one maintained client whose behavior covers the affected request usages.",
      "targets": "all"
    }
  ],
  "verification": [
    {
      "command": "npm run test --if-present",
      "purpose": "Run HTTP behavior and repository tests when defined."
    }
  ]
}
```

## Validation and coverage

The conformance check validates every checked-in rule against the standalone schema. The runtime additionally validates actual calendar dates, canonical PURL and VERS semantics, and review ordering. The schema describes object shape and its declared conditions. Follow-up schema alignment belongs to the standalone format schema work. Coverage of structured replacements and runtime needs belongs to the successor work. [Registry schema validation](https://github.com/velella-sh/ebb/issues/915) · [Successor coverage](https://github.com/velella-sh/ebb/issues/657)

Checking whether a producer preserved a rule ID across a correction requires the earlier revision alongside the updated document. A standalone producer vector only validates the supplied document.
