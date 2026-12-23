---
title: Lifecycle consequences
description: Evidence-linked operational milestones and operation states after a lifecycle transition.
layout: doc
permalink: /spec/lifecycle-consequences/
---

The lifecycle-consequences profile describes the operational consequences of a lifecycle transition. It is additive: legacy rule deadlines, `check()` matches and existing readers stay valid. A document validates against the [lifecycle-consequences v1 JSON Schema](https://velella.sh/ebb/api/v1/schemas/lifecycle-consequences.v1.schema.json) and uses `schemaVersion: "ebb.lifecycle-consequences.v1"`.

Rules may carry optional source-linked milestones in a `consequences` array. A Lambda runtime rule, for example, records separate deprecation, function-creation block and function-update block dates from the AWS Lambda runtimes table. No shutdown date is inferred when the source does not document one. Rules without `consequences` keep the legacy single-deadline behavior; `timeline()` exposes a single fallback milestone derived from the legacy event and never invents billing, forced-upgrade, API-disablement or shutdown effects.

### ELF-CONSEQUENCE-01

A consequence milestone MUST preserve its event type, operation, scope, date precision, projection status and source pointer. `event` is one of `deprecation`, `maintenance-end`, `security-end`, `creation-block`, `update-block`, `billing`, `forced-upgrade`, `api-disablement` or `shutdown`. `operation` is one of `create`, `update`, `deploy`, `invoke`, `use` or `none`; `scope` is one of `runtime`, `function`, `service`, `resource`, `package`, `account` or `api`. A milestone carries either a `date` with `datePrecision` `day` or `month`, or an inclusive `range` (`from` and `to` UTC calendar days) with `datePrecision` `range`. A `month` date is written `YYYY-MM` and covers the whole UTC month. `projection` is `documented`, `projected` or `conditional`: projected and conditional dates are not unconditional facts. `source` MUST name a title, HTTPS URL and non-empty pointer locating the claim within that source; `accessedAt`, `archiveUrl` and `archivedAt` are optional UTC day or URL metadata.

### ELF-CONSEQUENCE-02

Output milestones and operations MUST retain every milestone with a stable order. Milestones are ordered by effective start day, then by precision (`day`, `month`, `range`), then by their original input order so simultaneous or tied events keep a stable order. A revised projection MUST be evaluated on a copy; revising one milestone MUST NOT change unaffected milestones or legacy `check()` fields such as `event`, `date`, `daysLeft` or `status`. The query records the canonical versionless `purl`, the checked `version` and the UTC `asOf` day.

### ELF-CONSEQUENCE-03

Operations are evaluated independently on their own timeline. An operation state groups one `operation` and `scope` pair and reports `status`, `evidence` milestone ids and a human-readable `reason`. Before a documented boundary the status is `available`; on or after a day boundary it reflects the event (`deprecated` for `deprecation`, `restricted` for `maintenance-end`, `security-end`, `billing` or `forced-upgrade`, and `blocked` for `creation-block`, `update-block`, `api-disablement` or `shutdown`). Within a `month` or `range` boundary the status is `uncertain`. A `billing` or `forced-upgrade` milestone with `conditional` projection also reports `uncertain` once its boundary starts, because its condition is not known. An operation MUST NOT be reported as `available` unless documented milestone evidence establishes that boundary; otherwise its status is `unknown`. Effects that a rule does not document MUST NOT be inferred.

### ELF-CONSEQUENCE-04

Both `check()` and `timeline()` use the same evaluator. When a matching rule declares explicit `consequences`, its `check()` match includes a `consequences` object with the evaluated milestones and operation states. When it does not, the match keeps the legacy payload without a `consequences` property. `timeline()` always returns a lifecycle-consequences document, using the explicit consequences when present and the legacy milestone fallback otherwise. `ebb timeline` emits the same document, the MCP `timeline` tool wraps it with source URLs and context, and static rule data carries the rule's declared `consequences` milestones.

### ELF-CONSEQUENCE-05

A Lambda line exposes separate deprecation, creation-block and update-block milestones. A runtime without a documented shutdown date exposes no shutdown milestone or operation. A billing, forced-upgrade or API-disablement effect appears only when a service documents it. Unknown operations and undated legacy rules remain readable without claiming that an unaffected operation continues to work.

## Example output

<!-- example: output lifecycle-consequences.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.lifecycle-consequences.v1",
  "query": {
    "purl": "pkg:generic/aws-lambda-runtime/nodejs22.x",
    "version": "1.0.0",
    "asOf": "2027-08-01"
  },
  "milestones": [
    {
      "id": "serverless.aws-lambda.nodejs22.x:deprecation",
      "ruleId": "serverless.aws-lambda.nodejs22.x",
      "event": "deprecation",
      "operation": "use",
      "scope": "runtime",
      "date": "2027-05-30",
      "datePrecision": "day",
      "projection": "documented",
      "source": {
        "title": "AWS Lambda runtimes",
        "url": "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html",
        "pointer": "/supported/nodejs22.x/deprecation-date"
      }
    },
    {
      "id": "serverless.aws-lambda.nodejs22.x:creation-block",
      "ruleId": "serverless.aws-lambda.nodejs22.x",
      "event": "creation-block",
      "operation": "create",
      "scope": "function",
      "date": "2027-07-29",
      "datePrecision": "day",
      "projection": "documented",
      "source": {
        "title": "AWS Lambda runtimes",
        "url": "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html",
        "pointer": "/supported/nodejs22.x/block-function-create"
      }
    },
    {
      "id": "serverless.aws-lambda.nodejs22.x:update-block",
      "ruleId": "serverless.aws-lambda.nodejs22.x",
      "event": "update-block",
      "operation": "update",
      "scope": "function",
      "date": "2027-08-31",
      "datePrecision": "day",
      "projection": "documented",
      "source": {
        "title": "AWS Lambda runtimes",
        "url": "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html",
        "pointer": "/supported/nodejs22.x/block-function-update"
      }
    }
  ],
  "operations": [
    {
      "operation": "use",
      "scope": "runtime",
      "status": "deprecated",
      "evidence": ["serverless.aws-lambda.nodejs22.x:deprecation"],
      "reason": "deprecation applies on 2027-05-30 (serverless.aws-lambda.nodejs22.x:deprecation)"
    },
    {
      "operation": "create",
      "scope": "function",
      "status": "blocked",
      "evidence": ["serverless.aws-lambda.nodejs22.x:creation-block"],
      "reason": "creation-block applies on 2027-07-29 (serverless.aws-lambda.nodejs22.x:creation-block)"
    },
    {
      "operation": "update",
      "scope": "function",
      "status": "available",
      "evidence": ["serverless.aws-lambda.nodejs22.x:update-block"],
      "reason": "Documented boundary: update-block on 2027-08-31 (serverless.aws-lambda.nodejs22.x:update-block); update remains available before that date."
    }
  ]
}
```

## Release verification

The `lifecycle-consequences-6` acceptance key checks the clean packed candidate with `check()` and `ebb timeline`, including separate Lambda deprecation, creation-block and update-block milestones, no inferred shutdown, source-linked positive, negative and uncertain cases and the stable legacy payload. The same key runs during release verification against the published package and its matching signed data snapshot. A release record stores the CI run URL, commit, version, artifact digests and result; the published run is the final verification of the release output.
