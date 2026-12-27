/* The time slider's tool module: a package list or SBOM in, one dated row per package out. It runs
 * in the reader's browser and reads only the two data files the page declares. */

import { STACKS } from "../../../examples/stacks/stacks.js";
import { openLineIndex } from "../../../src/line-index.js";
import { purlIdentity } from "../../../src/purl.js";
import type { ExplorerData } from "../explorer.js";
import { MAX_INPUT_BYTES, parseInput } from "./input.js";
import { endedOn, notRecentSince, statusAt, timelineRows, type Row, type Status } from "./model.js";

/** Quiet and superseded describe release activity; only "ended" is a published end. */
const STATES: Record<Status, { label: string; tone?: string }> = {
  ended: { label: "Ended (published)", tone: "danger" },
  quiet: { label: "Quiet (not end of life)", tone: "warning" },
  superseded: { label: "Superseded", tone: "info" },
  notice: { label: "Notice", tone: "info" },
  open: { label: "No end reached", tone: "ok" },
  unknown: { label: "No data" },
};

/** The states a row goes through, probed on each day its state can change. */
export function rowTimeline(row: Row, today: string) {
  const days = row.notices.map((notice) => notice.date ?? today);
  if (row.line && row.line.state !== "active") days.push(notRecentSince(row.line.date));
  let last = statusAt(row, "1900-01-01", today);
  const timeline: { from?: string; label: string; tone?: string }[] = [{ ...STATES[last] }];
  for (const day of days.sort()) {
    const status = statusAt(row, day, today);
    if (status === last) continue;
    last = status;
    timeline.push({ from: day, ...STATES[status] });
  }
  return timeline;
}

/** Only the rules of the listed packages, so a long list does not scan every rule once per package. */
function rulesFor(data: ExplorerData, purls: ReadonlySet<string>): ExplorerData {
  return { ...data, rules: data.rules.filter((rule) => purls.has(purlIdentity(rule.purl))) };
}

export async function timeSlider(text: string, data: ExplorerData, lines: Uint8Array, today: string) {
  let input;
  try {
    input = parseInput(text);
  } catch (error) {
    return { status: "error" as const, message: (error as Error).message, records: [] };
  }
  // The site publishes an empty file when its data version has no line index.
  const index = lines.length ? await openLineIndex(lines) : undefined;
  const grouped = new Map<string, ExplorerData>();
  const rows: Row[] = [];
  for (const entry of input.packages) {
    let own = grouped.get(entry.purl);
    if (!own) grouped.set(entry.purl, (own = rulesFor(data, new Set([entry.purl]))));
    rows.push(...(await timelineRows([entry], own, index)));
  }
  const count = `${rows.length} ${rows.length === 1 ? "package" : "packages"}`;
  const skipped = input.skipped ? ` ${input.skipped} entries without a usable package URL were skipped.` : "";
  const activity = index ? "" : " This data version has no release activity, so no line shows as quiet.";
  return {
    status: "ok" as const,
    message: `${count} in data ${data.dataVersion}.${skipped}${activity}`,
    records: rows.map((row) => {
      const end = endedOn(row, today);
      const source = end?.source ?? row.notices[0]?.source ?? row.line?.url;
      return {
        Package: row.purl,
        Version: row.version ?? "Not given",
        timeline: rowTimeline(row, today),
        "Published events": [...new Set(row.notices.map((notice) => notice.event))].join(", ") || "—",
        "End date": end ? (end.date ?? "No published date") : "—",
        "Last release in line": row.line?.date ?? "—",
        ...(source && { source }),
      };
    }),
  };
}

type Input = { kind: "paste"; text: string } | { kind: "file"; bytes: Uint8Array } | { kind: "url"; value: string };

/** An address names an example and never carries a package list, so a link cannot plant one. */
function textOf(input: Input): string {
  if (input.kind === "paste") return input.text;
  if (input.kind === "file") return new TextDecoder().decode(input.bytes);
  return STACKS[input.value]!;
}

export default {
  contractVersion: 1,
  name: "ebb-time-slider",
  inputs: ["paste", "file", "url"],
  accept: [".json", ".txt"],
  maxInputBytes: MAX_INPUT_BYTES,
  async run(input: Input, context: { data(name: string): Promise<Uint8Array> }) {
    if (input.kind === "url" && !Object.hasOwn(STACKS, input.value)) {
      return {
        status: "error" as const,
        message: `No example has this name. Use ${Object.keys(STACKS).join(", ")}.`,
        records: [],
      };
    }
    const [rules, lines] = await Promise.all([
      context.data("_data/site-records/explorer.json"),
      context.data("_data/site-records/lines.idx"),
    ]);
    return timeSlider(
      textOf(input),
      JSON.parse(new TextDecoder().decode(rules)) as ExplorerData,
      lines,
      new Date().toISOString().slice(0, 10),
    );
  },
};
