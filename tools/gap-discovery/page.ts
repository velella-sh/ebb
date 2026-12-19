import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { tables } from "../precision/verify-vendor.js";
import type { GapWeek } from "../coverage/gaps.js";

export const metrics = "metrics/coverage/top-gaps.json";
const url = "https://github.com/velella-sh/ebb/blob/main/metrics/coverage/";
const header = ["Week of (UTC)", "Routed", "Closed", "Drafted", "No event", "Repeated failures", "Unmatched"];
function rows(weeks: GapWeek[]) {
  return [...weeks]
    .reverse()
    .map((w) => [w.week, w.routed, w.closed, w.drafted, w.noEvent, w.failing, w.unmatched].map(String));
}
export function render(weeks: GapWeek[]) {
  return [
    "<!-- discovery:start -->",
    "",
    "## Weekly dependency gaps",
    "",
    "Routed counts new package identities sent to importers. Closed counts packages where an importer drafted a rule or confirmed no lifecycle event. Drafts still need evidence review. Three failed checks on distinct days count as a repeated failure and stay outside the closed total. Unmatched counts distinct packages seen this week with no applicable importer.",
    "",
    ...[header, header.map(() => "---"), ...rows(weeks)].map((row) => "| " + row.join(" | ") + " |"),
    "",
    `[Unmatched types](${url}unmatched-types.json) · [Candidate sources and outcomes](${url}gap-candidates.jsonl) · [Excluded packages](${url}gap-excluded.jsonl) · [Weekly totals](${url}top-gaps.json)`,
    "",
    "<!-- discovery:end -->",
  ].join("\n");
}
export function check(html: string, weeks: GapWeek[]) {
  const table = tables(html).find((t) => t[0]?.[1] === "Routed");
  if (
    !weeks.length ||
    JSON.stringify(table) !== JSON.stringify([header, ...rows(weeks)]) ||
    !html.includes(url + "unmatched-types.json")
  )
    throw new Error("Public gaps page differs from weekly metrics");
}
export function writePage(weeks: GapWeek[]) {
  const path = "docs/gaps.md";
  const body = readFileSync(path, "utf8");
  const marker = /<!-- discovery:start -->[\s\S]*?<!-- discovery:end -->/;
  if (!marker.test(body)) throw new Error("Missing discovery section");
  writeFileSync(path, body.replace(marker, render(weeks)));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { weekly } = JSON.parse(readFileSync(metrics, "utf8"));
  const response = await fetch("https://velella.sh/ebb/gaps/", { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(String(response.status));
  check(await response.text(), weekly);
}
