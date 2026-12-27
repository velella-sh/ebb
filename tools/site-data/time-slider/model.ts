import type { LineIndex } from "../../../src/line-index.js";
import { releaseLineOf, type ReleaseLineState } from "../../../src/line-states.js";
import { exploreLifecycle, type ExplorerData } from "../explorer.js";
import type { Package } from "./input.js";

/** Events after which the publisher no longer maintains the version. Others are notices. */
const ENDS = new Set(["end-of-life", "end-of-support", "end-of-extended-support", "scheduled-end-of-life", "removed"]);

export interface Notice {
  rule: string;
  event: string;
  date: string | null;
  source: string;
}

export interface Row extends Package {
  notices: Notice[];
  /** Release activity of the version's line. Never an end of life. */
  line?: ReleaseLineState;
}

export type Status = "ended" | "quiet" | "superseded" | "notice" | "open" | "unknown";

export async function timelineRows(
  packages: readonly Package[],
  data: ExplorerData,
  index: LineIndex | undefined,
): Promise<Row[]> {
  return Promise.all(
    packages.map(async (entry) => {
      // Without a version no rule or line can be matched to what is installed.
      if (entry.version === undefined) return { ...entry, notices: [] };
      const found = exploreLifecycle(`${entry.purl} ${entry.version}`, data);
      const notices = found.records.map((record) => {
        const date = record["Lifecycle date"];
        return {
          rule: record.Rule,
          event: record.Event,
          date: /^\d{4}-\d\d-\d\d$/u.test(date) ? date : null,
          source: record.source,
        };
      });
      const release = releaseLineOf(entry.version);
      const line = (await index?.lookup(entry.purl))?.find((state) => state.line === release);
      return line ? { ...entry, notices, line } : { ...entry, notices };
    }),
  );
}

/** One year after the newest release: the day the line stopped counting as recent. */
export function notRecentSince(date: string): string {
  const next = `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
  return next.endsWith("-02-29") ? `${next.slice(0, 4)}-03-01` : next;
}

/** Earliest day the row reached an end; an undated end counts from today, when the data states it. */
export function endedOn(row: Row, today: string): Notice | undefined {
  return row.notices
    .filter((notice) => ENDS.has(notice.event))
    .sort((a, b) => (a.date ?? today).localeCompare(b.date ?? today))[0];
}

export function statusAt(row: Row, day: string, today: string): Status {
  const end = endedOn(row, today);
  if (end && (end.date ?? today) <= day) return "ended";
  const line = row.line;
  if (line && line.state !== "active" && notRecentSince(line.date) <= day) return line.state;
  if (row.notices.some((notice) => !ENDS.has(notice.event) && (notice.date ?? today) <= day)) return "notice";
  return row.notices.length || line ? "open" : "unknown";
}
