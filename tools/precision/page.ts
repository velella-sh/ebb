import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { history, type Report } from "./report.js";
import { tables } from "./verify-vendor.js";

function rows(report: Report) {
  const pct = (n: number) => (100 * n).toFixed(1) + "%";
  return report.groups.map((g) => [
    g.importer,
    String(g.size),
    g.size ? pct(g.precision) : "—",
    !g.size ? "—" : g.interval.map(pct).join(" to "),
    String(g.disagreements.length),
    String(g.unverified.length),
  ]);
}
export function render(report: Report) {
  return [
    "<!-- precision:start -->",
    "",
    "## Weekly precision",
    "",
    "Audit date " +
      report.date +
      " · [Download the sample and results](https://github.com/velella-sh/ebb/blob/main/metrics/precision/" +
      report.date +
      ".json)",
    "",
    "Precision counts independent confirmations divided by all sampled rules. Unverified rules remain in the denominator. We use a weekly seed to sample up to 97 entries per importer, targeting ±10 percentage points at 95% confidence. Smaller groups use every rule. Intervals use the Wilson method.",
    "",
    "After four weekly samples, the lower bound of their pooled interval becomes the minimum for new rules from that importer. Existing rules stay available. Two consecutive weeks with disagreements trigger the importer safety switch.",
    "",
    "| Importer | Sample | Precision | 95% interval | Disagreements | Unverified |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...rows(report).map((r) => "| " + r.join(" | ") + " |"),
    "",
    "<!-- precision:end -->",
  ].join("\n");
}
export function check(page: string, report: Report) {
  const table = tables(page).find((t) => t[0]?.[2] === "Precision");
  if (!page.includes("Audit date " + report.date) || JSON.stringify(table?.slice(1)) !== JSON.stringify(rows(report)))
    throw Error("Published precision differs from " + report.date);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = (await history()).at(-1)!;
  if (process.argv[2] === "public") {
    const response = await fetch("https://velella.sh/ebb/accuracy/", { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error(String(response.status));
    check(await response.text(), report);
  } else {
    const file = "docs/accuracy.md",
      page = await readFile(file, "utf8");
    if (!page.includes("<!-- precision:start -->")) throw Error("Missing precision section");
    await writeFile(file, page.replace(/<!-- precision:start -->[\s\S]*?<!-- precision:end -->/, render(report)));
  }
}
