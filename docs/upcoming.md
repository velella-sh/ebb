---
title: "Upcoming lifecycle deadlines"
description: "List scheduled and upcoming end-of-life and deprecation deadlines within a configurable time window using upcoming() and the ebb upcoming CLI command."
layout: list
list:
  collection: deadline-months
  sort: start
  fields: [title, count]
  columns:
    - field: title
      label: Month
    - field: count
      label: Deadlines
      kind: number
permalink: /upcoming/
---

# Upcoming lifecycle deadlines

[AI model retirements and provider feeds](/ai-models/) · [Evaluate at a fixed date](#evaluate-at-a-fixed-date) · [Browse published deadlines by month](#deadlines-by-month) · [Subscribe in a calendar app](#subscribable-calendar)

`upcoming(options?)` queries Ebb's active lifecycle data to find upcoming software deprecation and end-of-life deadlines within a configurable time window (defaulting to 90 days).

```ts
import { upcoming } from "@velella/ebb";
```

> [!TIP]
> `upcoming` operates purely on local, verified data with zero network access and deterministic date math.

---

## TypeScript API

### Basic usage

```ts
import { upcoming } from "@velella/ebb";

const result = upcoming({ within: "90d" });

console.log(`Found ${result.count} upcoming deadlines (until ${result.until}):`);
for (const item of result.items) {
  console.log(`- ${item.deadline} (${item.daysLeft}d left) [${item.severity}] ${item.purl}: ${item.title}`);
}
```

### Options

| Option | Type | Default | Description |
|---|---|---|---|
| `within` | `string \| number` | `"90d"` | Time window: `"30d"`, `"2w"`, `"3m"`, `"1y"`, or number of days. |
| `ecosystem` | `string \| string[]` | `undefined` | Filter by ecosystem name (e.g. `"npm"`, `["nodejs", "python"]`). |
| `purls` | `string[]` | `undefined` | Filter by specific package URL(s) (with or without version constraints). |
| `asOf` | `string` | Today (UTC) | Reference date (`YYYY-MM-DD`) for deterministic planning and testing. |
| `rules` | `RegistryV2Rule[]` | `undefined` | Custom rule set to evaluate instead of the bundled registry. |

### Return value

`upcoming()` returns an `UpcomingResult` object:

```ts
export interface UpcomingResult {
  readonly asOf: string;
  readonly within: string;
  readonly until: string;
  readonly count: number;
  readonly items: UpcomingItem[];
}
```

Each event item contains:

```ts
export interface UpcomingItem {
  readonly ruleId: string;
  readonly purl: string;
  readonly ecosystem: string;
  readonly event: LifecycleEvent;
  readonly title: string;
  readonly severity: Severity;
  readonly deadline: string; // YYYY-MM-DD; last day of month when datePrecision is "month"
  readonly datePrecision?: "day" | "month"; // set when the rule carries x-*.endOfLifeMonth
  readonly daysLeft: number;
  readonly estimated: boolean;
  readonly replacement: string | null;
  readonly sources: EvidenceSource[];
  readonly reviewedAt: string | null;
}
```

Events are sorted strictly by date ascending (soonest deadline first), then severity descending (`critical` > `high` > `medium` > `low` > `info`), with rule ID as tie-breaker.

---

## CLI usage

The `ebb upcoming` command provides terminal, Markdown, and JSON output:

```bash
# Default 90-day window
ebb upcoming

# Specify a 6-month window filtered by ecosystem
ebb upcoming --within 6m --ecosystem nodejs

# Filter by a specific package
ebb upcoming --purl pkg:npm/express --within 1y

# JSON output
ebb upcoming --within 30d --json

# Markdown table output
ebb upcoming --within 90d --format markdown
```

---

## MCP Resource

For AI coding agents and MCP clients, Ebb exposes the `ebb://upcoming` resource via `npx -y @velella/ebb mcp`, supporting optional `within`, `asOf`, and `ecosystem` parameters.

## Evaluate at a fixed date

Use `upcoming({ asOf: "2027-04-29" })` to move the start of the search window.
Use `asOf(date)` to check a dependency or batch against the same UTC day.
Pass a calendar date in `YYYY-MM-DD` format. Timestamps and offsets raise
an `invalid-date` error.

A scheduled end of life takes effect on the deadline itself. Compare Node 22
on the day before its deadline and on the deadline.

```ts
import assert from "node:assert/strict";
import { asOf } from "@velella/ebb";

const before = asOf("2027-04-29").check("node", "22.11.0");
const onDeadline = asOf("2027-04-30").check("node", "22.11.0");
assert.equal(before.status, "scheduled");
assert.equal(onDeadline.status, "end-of-life");
```

For a past date, the client hides rules first observed after that day.
It uses the installed data, so pin the data version to reproduce a result.
Filtering by observation date cannot recover earlier edits to a rule.

### Plan a migration

Assess an entire SBOM or dependency list against a future target deployment date:

```ts
import { asOf } from "@velella/ebb";

const targetDate = "2028-06-01";
const client = asOf(targetDate);

const dependencies = [
  { purl: "pkg:github/nodejs/node", version: "22.11.0" },
  { purl: "pkg:npm/left-pad", version: "1.3.0" },
  { purl: "pkg:github/python/cpython", version: "3.12.0" },
];

const batch = client.checkAll(dependencies);

console.log(`Summary as of ${targetDate}:`);
console.log(`- End of life: ${batch.summary.byStatus["end-of-life"]}`);
console.log(`- Deprecated:  ${batch.summary.byStatus.deprecated}`);
console.log(`- Clean (OK):  ${batch.summary.byStatus.ok}`);
```

### Command line

Check one version, export JSON or evaluate an entire inventory.

```bash
ebb as-of 2027-05-01 node 22.11.0 # exit 1
ebb as-of 2027-05-01 pkg:github/nodejs/node@22.11.0 --json # exit 1
ebb check-all sbom.json --as-of 2028-01-01 # exit 1
```

### MCP checks

The MCP `check` and `check_all` tools accept an optional `as_of` parameter:

```json
{
  "tool": "check",
  "arguments": {
    "purl": "pkg:github/nodejs/node@22.11.0",
    "as_of": "2027-05-01"
  }
}
```

## Subscribable calendar

Ebb publishes [iCalendar](https://www.rfc-editor.org/rfc/rfc5545) feeds of lifecycle deadlines. A feed is a static file on the site. It changes when the site is published from `main`. Calendar apps fetch the latest published file on their own schedules.

The aggregate feeds include deadlines from the last 30 days and the next 24 months. A component feed exists only when that component still has a deadline ahead, and it lists those future deadlines.

### Feeds

| Feed | URL |
| :--- | :--- |
| Everything | <https://velella.sh/ebb/api/v1/calendar/all.ics> |
| One ecosystem | <https://velella.sh/ebb/api/v1/calendar/npm.ics> |
| Node.js ecosystem | <https://velella.sh/ebb/api/v1/calendar/nodejs.ics> |
| Node.js runtime | <https://velella.sh/ebb/api/v1/calendar/generic/nodejs.ics> |

Replace `npm` with any ecosystem name, such as `python` or `github-actions`. A component feed follows the static API path with a `.ics` suffix. Component documents in the static API include a `calendar` URL when that file exists.

### Google Calendar

1. Open [Google Calendar](https://calendar.google.com/) on the web.
2. Next to **Other calendars**, choose **+** and then **From URL**.
3. Paste a feed URL from the table and add the calendar.

Google refreshes a subscribed calendar on its own schedule.

### Apple Calendar

1. In Calendar, choose **File → New Calendar Subscription**.
2. Paste a feed URL and continue.
3. Set **Auto-refresh** to every day or every week.

### Outlook

1. Open Outlook on the web and choose **Add calendar**.
2. Choose **Subscribe from web**.
3. Paste a feed URL and import it.

Outlook refreshes the subscription on its own schedule.

### From code

`toICal` renders the same kind of calendar for a filter. By default it uses the latest review date in the selected data. Pass `asOf` to set the start of the window:

```ts
import { toICal } from "@velella/ebb";

const ics = toICal({ ecosystem: "nodejs", within: "24m", asOf: "2026-11-12" });
```

The same rules and the same dates always produce the same bytes.

## Deadlines by month

The calendar starts with the current UTC month and includes all later deadlines in the signed Ebb release.
