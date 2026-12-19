import { metricItems } from "../metrics/header.js";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { defaultGitHubRunner, type IssueRecord, type RenderedCandidateIssue } from "../importers/candidate-issues.js";
import { DEFAULT_MAX_OPEN_DISAGREEMENTS, DISAGREEMENT_LABELS } from "../importers/disagreements.js";
import type { Report, Row } from "./compare.js";
import type { Judgment } from "./page.js";

const exec = promisify(execFile);
const marker = /<!-- ebb-accuracy-disagreement: ([0-9a-f]{24}) -->/u;
const keyOf = ({ product, cycle, field }: Row) =>
  createHash("sha256")
    .update(JSON.stringify([product, cycle, field]))
    .digest("hex")
    .slice(0, 24);

export function planIssues(rows: Row[], triage: Judgment[], previous: IssueRecord[]): RenderedCandidateIssue[] {
  const prior = previous.flatMap((issue) => {
    const tag = marker.exec(issue.body ?? "")?.[1];
    return tag ? [{ tag, open: issue.state?.toUpperCase() !== "CLOSED" }] : [];
  });
  const tracked = new Set(prior.map(({ tag }) => tag));
  const slots = Math.max(0, DEFAULT_MAX_OPEN_DISAGREEMENTS - prior.filter(({ open }) => open).length);
  return rows
    .filter(
      (row) =>
        row.outcome === "differ" &&
        !triage.some(
          (item) =>
            item.product === row.product &&
            item.cycle === row.cycle &&
            item.field === row.field &&
            item.ebb === row.ebb[0]?.date &&
            item.upstream === row.upstream,
        ) &&
        !tracked.has(keyOf(row)),
    )
    .slice(0, slots)
    .map((row) => {
      const key = keyOf(row);
      const sources = [...new Set(row.ebb.flatMap(({ sources }) => sources.map(({ url }) => url)))];
      return {
        ruleId: key,
        title: `data: accuracy benchmark disagrees for ${row.product} ${row.cycle} (${row.field})`,
        body: [
          `<!-- ebb-accuracy-disagreement: ${key} -->`,
          "",
          "| Source | Date | Evidence |",
          "| --- | --- | --- |",
          `| Ebb | ${row.ebb[0]?.date} | ${sources.join(", ") || row.ebbPolicy || "Unavailable"} |`,
          `| endoflife.date | ${row.upstream} | ${row.upstreamPolicy || "Unavailable"} |`,
          "",
          "Compare both definitions with the vendor's statement before changing a rule.",
        ].join("\n"),
        labels: DISAGREEMENT_LABELS,
      };
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [reportPath, repo] = process.argv.slice(2);
  if (!reportPath || !repo) throw new Error("Usage: node dist/tools/accuracy/issues.js <report.json> <owner/repo>");
  const report = JSON.parse(await readFile(reportPath, "utf8")) as Report;
  const triage = metricItems(await readFile("metrics/accuracy/triage.json", "utf8")) as Judgment[];
  if (!report.rows.some(({ outcome }) => outcome === "differ")) {
    console.log("No disagreements.");
  } else {
    const { stdout } = await exec("gh", [
      "api",
      "--paginate",
      `repos/${repo}/issues?state=all&per_page=100`,
      "--jq",
      '.[] | select((.body // "") | contains("<!-- ebb-accuracy-disagreement: ")) | {title,body,state}',
    ]);
    const previous = stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as IssueRecord);
    const issues = planIssues(report.rows, triage, previous);
    for (const issue of issues) {
      const created = await defaultGitHubRunner.createIssue(issue, repo);
      console.log(created.url ?? issue.title);
    }
    console.log(`Opened ${issues.length} accuracy disagreement issue(s).`);
  }
}
