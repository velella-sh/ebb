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

[Browse published deadlines by month](#deadlines-by-month) · [Subscribe in a calendar app](#subscribable-calendar)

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
