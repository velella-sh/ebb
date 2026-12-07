import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const statuses = ["ok", "scheduled", "deprecated", "unsupported", "end-of-life", "removed", "error"];

export interface ActionOutput {
  exitCode?: number;
  components?: number;
  statuses?: Record<string, number>;
  summaryBytes?: number;
  summaryFormatVersion?: number;
  cliMs?: number;
  unresolvedActionRefs?: number;
}

export interface CanaryReport {
  repository: string | undefined;
  exitCode: number;
  components: number;
  statuses: Record<string, number>;
  summaryBytes: number;
  summaryFormatVersion: number;
  checkoutMs: number;
  sbomMs: number;
  actionMs: number;
  cliMs: number;
  unresolvedActionRefs: number;
  hardFailure: boolean;
}

export function collectReport(env: Record<string, string | undefined>): CanaryReport {
  const output = JSON.parse(env["ACTION_REPORT"] || "{}") as ActionOutput;
  const exitCode = output.exitCode ?? 2;
  const isExpected = env["ACTION_OUTCOME"] === "success" ? exitCode === 0 : exitCode === 1;
  const unresolvedActionRefs = output.unresolvedActionRefs ?? 0;
  return {
    repository: env["CANARY_REPOSITORY"],
    exitCode,
    components: output.components ?? 0,
    statuses: output.statuses ?? {},
    summaryBytes: output.summaryBytes ?? 0,
    summaryFormatVersion: output.summaryFormatVersion ?? 0,
    checkoutMs: Number(env["CHECKOUT_MS"] || 0),
    sbomMs: Number(env["SBOM_MS"] || 0),
    actionMs: Number(env["ACTION_MS"] || 0),
    cliMs: output.cliMs ?? 0,
    unresolvedActionRefs,
    hardFailure: !isExpected || (output.statuses?.error ?? 0) > unresolvedActionRefs,
  };
}

export function summarize(
  repositories: string[],
  reports: Map<string, CanaryReport>,
): { failures: string[]; markdown: string } {
  const failures: string[] = [];
  const timings: number[] = [];
  const unresolved: string[] = [];
  const lines = [
    "### Ebb Action canary",
    "",
    "| Repository | Exit | Checked | Verdict counts | Checkout ms | SBOM ms | Action ms | CLI ms | Summary bytes |",
    "| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const repository of repositories) {
    const report = reports.get(repository);
    if (!report) {
      failures.push(repository);
      lines.push(`| ${repository} | missing | – | – | – | – | – | – | – |`);
      continue;
    }
    const counts = statuses.map((status) => `${status}: ${report.statuses[status] ?? 0}`).join(", ");
    const { exitCode, components, checkoutMs, sbomMs, actionMs, cliMs, summaryBytes } = report;
    lines.push(
      `| ${repository} | ${exitCode} | ${components} | ${counts} | ${checkoutMs} | ${sbomMs} | ${actionMs} | ${cliMs} | ${summaryBytes} |`,
    );
    if (report.hardFailure) failures.push(repository);
    else timings.push(actionMs);
    if (report.unresolvedActionRefs) unresolved.push(`${repository} (${report.unresolvedActionRefs})`);
  }
  if (timings.length > 0) {
    timings.sort((a, b) => a - b);
    const median = ((timings[Math.floor((timings.length - 1) / 2)] ?? 0) + (timings[Math.floor(timings.length / 2)] ?? 0)) / 2;
    lines.push("", `Median Action time: ${median} ms (${timings.length} completed repositories).`);
  }
  if (unresolved.length > 0) {
    lines.push("", `Unassessed Action commit refs tracked in [#1622](https://github.com/velella-sh/ebb/issues/1622): ${unresolved.join(", ")}.`);
  }
  if (failures.length > 0) lines.push("", `Execution failures: ${failures.join(", ")}.`);
  return { failures, markdown: lines.join("\n") + "\n" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , mode, first, second] = process.argv;
  if (!first) throw new Error("Usage: report.ts collect <report> | summary <repos.json> <reports directory>");
  if (mode === "collect") {
    writeFileSync(first, JSON.stringify(collectReport(process.env)) + "\n");
  } else if (mode === "summary" && second) {
    const repositories = (JSON.parse(readFileSync(first, "utf8")) as Array<{ owner: string; name: string }>).map(
      ({ owner, name }) => `${owner}/${name}`,
    );
    const reports = new Map<string, CanaryReport>();
    for (const repository of repositories) {
      const file = join(second, `${repository.replace("/", "--")}.json`);
      if (existsSync(file)) reports.set(repository, JSON.parse(readFileSync(file, "utf8")) as CanaryReport);
    }
    const result = summarize(repositories, reports);
    writeFileSync("canary-summary.md", result.markdown);
    console.log(result.failures.length);
  } else {
    throw new Error("Usage: report.ts collect <report> | summary <repos.json> <reports directory>");
  }
}
