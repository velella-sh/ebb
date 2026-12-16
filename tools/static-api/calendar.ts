/**
 * Static iCalendar feeds. One file for everything, one per ecosystem, and one per
 * component that still has a deadline on or after the data date.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { purlToApiPath } from "../../src/api.js";
import { latestReview, toICal } from "../../src/export/ical.js";
import { purlIdentity } from "../../src/purl.js";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { addDays, addMonths } from "../../src/upcoming.js";

/** Events older than this stay out of the aggregate feeds. */
const CALENDAR_LOOKBACK_DAYS = 30;
/** How far ahead the aggregate feeds look, measured from the data date. */
const CALENDAR_AHEAD_MONTHS = 24;

export interface WriteCalendarsOptions {
  outDir: string;
  rules: readonly RegistryV2Rule[];
  ecosystems: readonly string[];
  baseUrl: string;
  /** Build timestamp. Its calendar day is the reference for the rolling feed windows. */
  createdAt: string;
}

function calendarFeedPath(purl: string): string {
  return `calendar/${purlToApiPath(purl).replace(/\.json$/, ".ics")}`;
}

function referenceDay(stamp: string): string {
  return stamp.slice(0, 10);
}

function daysBetween(start: string, end: string): number {
  return (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;
}

function aggregateWindow(reference: string): { asOf: string; within: number } {
  const asOf = addDays(reference, -CALENDAR_LOOKBACK_DAYS);
  const until = addMonths(reference, CALENDAR_AHEAD_MONTHS);
  return { asOf, within: daysBetween(asOf, until) };
}

async function writeFeed(outDir: string, relativePath: string, body: string): Promise<void> {
  const file = join(outDir, relativePath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body, "utf8");
}

/**
 * Writes the `.ics` feeds under `outDir/calendar/` and returns the public feed URL
 * for each component that has a deadline on or after the data date.
 */
export async function writeCalendars(options: WriteCalendarsOptions): Promise<Map<string, string>> {
  const reference = referenceDay(options.createdAt);
  const window = aggregateWindow(reference);
  const shared = {
    rules: options.rules,
    stamp: latestReview(options.rules),
    baseUrl: options.baseUrl,
  };

  await writeFeed(options.outDir, "calendar/all.ics", toICal({ ...shared, ...window, name: "Ebb" }));

  const ecosystems = [...options.ecosystems].sort();
  for (const ecosystem of ecosystems) {
    await writeFeed(
      options.outDir,
      `calendar/${ecosystem}.ics`,
      toICal({ ...shared, ...window, ecosystem, name: `Ebb ${ecosystem}` }),
    );
  }

  const byComponent = new Map<string, RegistryV2Rule[]>();
  for (const rule of options.rules) {
    const identity = purlIdentity(rule.purl);
    const group = byComponent.get(identity) ?? [];
    group.push(rule);
    byComponent.set(identity, group);
  }

  const feeds = new Map<string, string>();
  for (const [identity, rules] of byComponent) {
    let latest: string | undefined;
    for (const { deadline } of rules) {
      if (isIsoDate(deadline) && deadline >= reference && (!latest || deadline > latest)) latest = deadline;
    }
    if (!latest) continue;
    const relativePath = calendarFeedPath(identity);
    await writeFeed(
      options.outDir,
      relativePath,
      toICal({
        rules,
        asOf: reference,
        within: daysBetween(reference, latest),
        stamp: shared.stamp,
        baseUrl: shared.baseUrl,
        name: `Ebb ${identity}`,
      }),
    );
    feeds.set(identity, `${options.baseUrl}/${relativePath}`);
  }
  return feeds;
}
