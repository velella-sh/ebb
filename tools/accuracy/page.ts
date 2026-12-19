import { metricItems } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { outcomes, type Report, summarize } from "./compare.js";
import { fields } from "./fetch.js";

export interface Judgment {
  product: string;
  cycle: string;
  field: string;
  ebb: string;
  upstream: string;
  verdict: "Ebb wrong" | "endoflife.date wrong" | "different definitions" | "vendor unclear";
  vendor: string;
  archive: string | null;
  explanation: string;
}

const start = "<!-- accuracy-results:start -->";
const end = "<!-- accuracy-results:end -->";
function link(url: string | null, label = "vendor"): string {
  if (!url) return "Unavailable";
  const href = new URL(url).href.replaceAll("(", "%28").replaceAll(")", "%29");
  return `[${label}](${href})`;
}
const rate = (count: number, total: number) => (total ? `${((count / total) * 100).toFixed(1)}%` : "Unavailable");

export function renderPage(page: string, report: Report, raw: string, triage: Judgment[]): string {
  const { compared, counts } = summarize(report.rows);
  const title = outcomes.map((outcome) => outcome[0]!.toUpperCase() + outcome.slice(1));
  const resultRows = [
    `Ebb bundled data ${report.ebbDataVersion} · endoflife.date fetched ${report.fetchedAt}`,
    "",
    `- Compared **${compared}** of **${report.rows.length}** rows across **${report.products.length}** mapped products.`,
    `- Exact-day agreement was **${rate(counts.agree, compared)}** (${counts.agree}/${compared}).`,
    `- Agreement including coarser dates was **${rate(counts.agree + counts["agree at coarser precision"], compared)}** (${counts.agree + counts["agree at coarser precision"]}/${compared}).`,
    `- [Download the raw benchmark JSON](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/${raw}).`,
    "",
    `- Reproduce this report with \`node dist/tools/accuracy/compare.js metrics/accuracy/endoflife-${raw} metrics/accuracy/${raw} --recorded\` and \`node dist/tools/accuracy/page.js metrics/accuracy/${raw}\`.`,
    "",
    "### Outcomes",
    "",
    "| Outcome | Rows |",
    "| --- | ---: |",
    ...outcomes.map((outcome, i) => `| ${title[i]} | ${counts[outcome]} |`),
    "",
    "### Results by product",
    "",
    ...report.products.flatMap((product) => {
      const byProduct = report.rows.filter((row) => row.product === product);
      return [
        `#### ${product}`,
        "",
        `| Date field | ${title.join(" | ")} |`,
        `| --- | ${outcomes.map(() => "---:").join(" | ")} |`,
        ...fields.map((field) => {
          const { counts } = summarize(byProduct.filter((row) => row.field === field));
          return `| ${field} | ${outcomes.map((outcome) => counts[outcome]).join(" | ")} |`;
        }),
        "",
      ];
    }),
    "### Disagreements",
    "",
    ...report.rows
      .filter(({ outcome }) => outcome === "differ")
      .map((row) => {
        const ebb = row.ebb[0]!.date;
        const judgment = triage.find(
          (item) =>
            item.product === row.product &&
            item.cycle === row.cycle &&
            item.field === row.field &&
            item.ebb === ebb &&
            item.upstream === row.upstream,
        );
        const urls = [row.ebb[0]!.sources[0]?.url ?? row.ebbPolicy, row.upstreamPolicy].filter(
          (url, i, all) => all.indexOf(url) === i,
        );
        const evidence = urls.map((url) => link(url)).join(" · ");
        return `- **${row.product} ${row.cycle}, ${row.field}** — Ebb ${ebb}, endoflife.date ${row.upstream}. ${judgment ? `${judgment.verdict}. ${judgment.explanation} ${link(judgment.vendor, "Decision source")}${judgment.archive ? ` · ${link(judgment.archive, "Archive")}` : ""}.` : "Awaiting vendor review."} ${evidence}`;
      }),
  ];
  if (!page.includes(start) || !page.includes(end)) throw new Error("Missing accuracy result markers");
  return `${page.split(start)[0]}${start}\n\n${resultRows.join("\n")}\n\n${end}${page.split(end)[1]}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reportPath = process.argv[2];
  if (!reportPath) throw new Error("Usage: node dist/tools/accuracy/page.js <report.json>");
  const page = await readFile("docs/accuracy.md", "utf8");
  const report = JSON.parse(await readFile(reportPath, "utf8")) as Report;
  const triage = metricItems(await readFile("metrics/accuracy/triage.json", "utf8")) as Judgment[];
  await writeFile("docs/accuracy.md", renderPage(page, report, basename(reportPath), triage));
}
