import type { CheckAllEntry, CheckAllItem } from "../../check-all.js";
import { releaseLineOf } from "../../line-states.js";

/**
 * Official end dates beside release activity, one block per component. No color and no columns, so it
 * reads the same in a narrow terminal. Dated components come first, earliest first.
 */
export function formatTimelineView(items: readonly CheckAllItem[], results: readonly CheckAllEntry[]): string {
  const blocks = results.map((result, index) => {
    const { purl, version } = items[index]!;
    const lines = [version && !purl.includes(`@${version}`) ? `${purl}@${version}` : purl];
    let first = "9999-99-99";
    if (result.status === "error") {
      lines.push(`  not checked: ${result.code}`);
      return { first, lines };
    }
    // An undated rule adds nothing beside a dated one for the same event.
    const matches = result.matches.filter(
      ({ event, date }) => date || !result.matches.some((other) => other.event === event && other.date),
    );
    for (const match of matches) {
      if (match.date && match.date < first) first = match.date;
      const date = match.datePrecision === "month" ? match.date?.slice(0, 7) : match.date;
      lines.push(`  official: ${match.event} ${date ?? "(no date)"}`);
    }
    if (!result.matches.length) lines.push(`  official: ${result.status === "no-data" ? "no data" : "none recorded"}`);
    const state = result.lineState;
    if (state) {
      lines.push(`  releases: ${state.state} (line ${state.line})`);
      lines.push(`    last ${state.date}, seen ${state.observed}`);
    } else {
      const line = releaseLineOf(version);
      lines.push(`  releases: unknown${line === undefined ? "" : ` (line ${line})`}`);
    }
    return { first, lines };
  });
  blocks.sort((a, b) => a.first.localeCompare(b.first));
  return [
    "",
    "Timeline",
    ...blocks.flatMap(({ lines }) => ["", ...lines]),
    "",
    "quiet: no release in the past year.",
    "It is not end of life.",
    "",
  ].join("\n");
}
