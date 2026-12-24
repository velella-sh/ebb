#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

// Runs from source (action.yml) and from the compiled copy under dist/, so find the package root by walking up.
function findRoot(start: string): string {
  let dir = start;
  while (!existsSync(join(dir, "package.json"))) {
    const parent = dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
  return dir;
}

const rootDir = findRoot(dirname(fileURLToPath(import.meta.url)));

type Env = Record<string, string | undefined>;
interface Io {
  stdout: { write(text: string): unknown };
  stderr: { write(text: string): unknown };
}
interface Match {
  event: string;
  date?: string | null;
  replacement?: string | null;
  ruleId?: string;
  sources?: Array<{ url: string }>;
}
interface ItemResult {
  status: string;
  code?: string;
  message?: string;
  matches: Match[];
}
interface DataStatus {
  source?: string;
  version?: string;
  ageDays?: number;
  stale?: boolean;
}
export interface Outcome {
  results: ItemResult[];
  items?: Array<{ purl: string; version: string }>;
  summary: { total: number; byStatus: Record<string, number>; errors: number };
  dataStatus?: DataStatus;
}
export interface Finding {
  label: string;
  status: string;
  date?: string | null;
  replacement?: string | null;
  ruleId?: string;
  sources?: Array<{ url: string }>;
  message?: string;
  knownSha?: boolean;
}
const usage = "https://github.com/velella-sh/ebb/tree/main/action#usage";
const maxSummaryBytes = 1024 * 1024;
const levels: Record<string, number> = { "no-data": 0, ok: 0, scheduled: 1, deprecated: 2, unsupported: 3, "end-of-life": 4, removed: 5, error: 6 };

export function shouldFail(status: string, threshold = "deprecated"): boolean {
  return threshold !== "none" && threshold !== "never" && (levels[status] ?? 6) >= (levels[threshold] ?? 2);
}

function annotationText(text: unknown): string {
  return String(text).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

export function formatAnnotation(status: string, label: string, details: string): string {
  const error = status !== "scheduled" && status !== "ok";
  const command = error ? "error title=Ebb Lifecycle Finding" : "warning title=Ebb Lifecycle Notice";
  return `::${command}::${annotationText(label)}: ${status} - ${annotationText(details)}`;
}

function cell(value: unknown): string {
  return String(value ?? "–")
    .slice(0, 1000)
    .replace(/[\p{Cc}]/gu, " ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("|", "&#124;")
    .replaceAll("`", "&#96;")
    .replaceAll("[", "&#91;")
    .replaceAll("]", "&#93;");
}

function evidence(url: string | undefined): string {
  if (!url) return "–";
  try {
    const link = new URL(url);
    if (link.protocol === "https:" || link.protocol === "http:") {
      return `[Evidence](<${link.href.replaceAll("|", "%7C")}>)`;
    }
  } catch {
    // Older data can lack evidence.
  }
  return "–";
}

const migrationGuide = "https://velella.sh/ebb/ci-surface-migration/";
const failOnNotice = `::warning title=Ebb fail-on Deprecated::The fail-on input is deprecated and will be removed in 0.4.0. Apply your own gate to CLI or MCP verdicts. Migration guide: ${migrationGuide}#github-action-fail-on`;

function writeSummary(summaryFile: string | undefined, text: string): void {
  if (!summaryFile) return;
  try {
    appendFileSync(summaryFile, `${text}\n`, "utf8");
  } catch {
    // The result is still available in the job log.
  }
}

function writeReport(env: Env, report: object): void {
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `report=${JSON.stringify(report)}\n`, "utf8");
}

function fail(env: Env, io: Io, cause: string, remedy: string, cliMs = 0, docs?: string): number {
  const details = `${cell(cause)} ${cell(remedy)}`;
  const reference = docs ? `[Error reference](${docs}) ` : "";
  const summary = `### Ebb Action error\n\n${details} ${reference}[Usage](${usage})\n`;
  writeSummary(env.GITHUB_STEP_SUMMARY, summary);
  io.stderr.write(`Error: ${details}\n`);
  writeReport(env, { exitCode: 2, components: 0, cliMs, summaryBytes: Buffer.byteLength(summary + "\n") });
  return 2;
}

function readCliDiagnostic(text: string): { message: string; fix: string; docs: string } | undefined {
  try {
    const { message, fix, docs } = JSON.parse(text) as Record<string, unknown>;
    if (
      typeof message === "string" &&
      typeof fix === "string" &&
      typeof docs === "string" &&
      /^https:\/\/velella\.sh\/ebb\/errors\/#[a-z-]+$/.test(docs)
    ) {
      return { message, fix, docs };
    }
  } catch {
    // Older published CLI versions write plain text.
  }
}

function cliCommand(ref: string | undefined): string[] {
  const builtCli = resolve(rootDir, "dist/src/cli.js");
  if (!ref) {
    if (!existsSync(builtCli)) {
      throw new Error("The local Ebb Action needs a build. Run npm ci and npm run build before uses: ./.");
    }
    return [process.execPath, builtCli];
  }

  const { version } = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8")) as { version: string };
  const exactTag = /^v\d+\.\d+\.\d+(?:[-+].+)?$/u.test(ref);
  const majorTag = /^v\d+$/u.test(ref);
  if ((exactTag && ref !== `v${version}`) || (majorTag && ref !== `v${version.split(".")[0]}`)) {
    throw new Error(`Action tag ${ref} does not match @velella/ebb@${version}. Use the matching released tag.`);
  }
  return ["npm", "exec", "--yes", "--ignore-scripts", `--package=@velella/ebb@${version}`, "--", "ebb"];
}

function runCli([command, ...prefix]: string[], args: string[], env: Env, input?: string) {
  if (!command) throw new Error("The Ebb CLI command is empty.");
  return spawnSync(command, [...prefix, ...args], {
    encoding: "utf8",
    env: { ...env, NO_COLOR: "1", EBB_ACTION_CONTEXT: "1" },
    input,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 120_000,
  });
}

function runSbom(cli: string[], file: string, output: string, env: Env, io: Io): number {
  const result = runCli(cli, ["sbom", "enrich", "--out", output, "--", file], env);
  try {
    if (result.status !== 0 || result.error) throw new Error(result.error?.message || result.stderr?.trim());
    const summary = JSON.parse(result.stdout) as { checked: number; enriched: number; notIdentified: unknown[] };
    const text = [
      "### Ebb SBOM enrichment",
      "",
      `- Components checked: ${summary.checked}`,
      `- Components enriched: ${summary.enriched}`,
      `- Components not identified: ${summary.notIdentified.length}`,
      "",
    ].join("\n");
    writeSummary(env.GITHUB_STEP_SUMMARY, text);
    io.stdout.write(text);
    return 0;
  } catch (error) {
    return fail(env, io, `SBOM enrichment failed. ${(error as Error).message}`, "Check that the SBOM is readable and the output path is writable.");
  }
}

function findingRows(outcome: Outcome, labels: string[]): Finding[] {
  return outcome.results.flatMap((result, index): Finding[] => {
    const label = labels[index] ?? `component ${index + 1}`;
    if (result.status === "error") {
      const knownSha = result.code === "invalid-version" &&
        outcome.items?.[index]?.purl.startsWith("pkg:github/") === true &&
        /^[a-f0-9]{40}$/iu.test(outcome.items[index]?.version ?? "");
      const remedy = knownSha
        ? "Provide a verified release version for this pinned Action when available."
        : "Check the component PURL and version, then regenerate the SBOM.";
      return [{ label, status: "error", message: `${result.message} ${remedy}`, knownSha }];
    }
    return result.matches.map((match) => ({ label, status: match.event, ...match }));
  }).sort((a, b) => (levels[b.status] ?? 6) - (levels[a.status] ?? 6) ||
    (a.date ?? "9999").localeCompare(b.date ?? "9999"));
}

function dataFooter(status: DataStatus | undefined): string {
  if (!status) return "";
  const data = `\n*Lifecycle data: ${cell(status.source)} (${cell(status.version)}) · ${status.ageDays}d old*\n`;
  return status.stale
    ? data + "\n> ⚠️ **Warning:** Lifecycle data is stale. Run `ebb update` to refresh.\n"
    : data;
}

const table = "| Component | Status | Deadline | Replacement | Rule | Evidence or remedy |\n| --- | --- | --- | --- | --- | --- |\n";

export function formatSummary(outcome: Outcome, findings: Finding[], asOf?: string): string {
  const { total, byStatus, errors } = outcome.summary;
  const counts = Object.keys(levels).map((status) => `| ${status} | ${status === "error" ? errors : (byStatus[status] ?? 0)} |`);
  const heading = asOf ? ` (as of ${cell(asOf)})` : "";
  let text = [
    `### Ebb Lifecycle Check Summary${heading}`,
    "",
    "| Status | Count |",
    "| --- | ---: |",
    `| **Total Checked** | ${total} |`,
    ...counts,
    "",
  ].join("\n") + "\n";
  const footer = dataFooter(outcome.dataStatus);

  if (findings.length === 0) return text + "No lifecycle findings.\n" + footer;
  text += "#### Findings\n\n" + table;

  let bytes = Buffer.byteLength(text + footer) + 256 + Buffer.byteLength(table);
  let shown = 0;
  for (const finding of findings) {
    const { label, status, date, replacement, ruleId, sources, message } = finding;
    const support = message ? cell(message) : evidence(sources?.[0]?.url);
    const row = `| ${cell(label)} | ${status} | ${cell(date)} | ${cell(replacement)} | ${cell(ruleId)} | ${support} |\n`;
    bytes += Buffer.byteLength(row);
    if (bytes >= maxSummaryBytes) break;
    if (shown === 50) text += `\n<details>\n<summary>More findings (${findings.length - 50})</summary>\n\n${table}`;
    text += row;
    shown += 1;
  }
  if (shown > 50) text += "\n</details>\n";
  if (shown < findings.length) text += `\n${findings.length - shown} findings omitted from this summary due to the size limit.\n`;
  return text + footer;
}

export function runAction(env: Env = process.env, io: Io = { stdout: process.stdout, stderr: process.stderr }): number {
  const purls = (env.INPUT_PURLS || "").trim();
  const file = (env.INPUT_FILE || "").trim();
  const sbom = (env.INPUT_SBOM || "").trim();
  const sbomOutput = (env.INPUT_SBOM_OUTPUT || "").trim();
  const asOf = (env.INPUT_AS_OF || "").trim();
  const failOnInput = (env.INPUT_FAIL_ON || "").trim();
  const failOn = (failOnInput || "deprecated").toLowerCase();

  if (sbom && (purls || file)) return fail(env, io, "Use 'sbom' separately from 'purls' or 'file'.", "Choose one input mode.");
  if (!sbom && sbomOutput) return fail(env, io, "'sbom-output' requires 'sbom'.", "Provide an SBOM to enrich.");
  if (!sbom && !file && !purls) {
    return fail(env, io, "Either 'purls' or 'file' input must be provided to velella-sh/ebb action.", "Set one input.");
  }

  let cli;
  try {
    cli = cliCommand(env.EBB_ACTION_REF);
  } catch (error) {
    return fail(env, io, (error as Error).message, "Review the workflow ref and setup.");
  }
  if (sbom) return runSbom(cli, sbom, sbomOutput || "ebb-enriched-sbom.json", env, io);

  const args = ["check-all", "--json"];
  if (asOf) args.push("--as-of", asOf);
  args.push("--", file || "-");
  const started = performance.now();
  const result = runCli(cli, args, env, file ? undefined : purls);
  const cliMs = Math.round(performance.now() - started);
  let outcome: Outcome;
  try {
    if (result.error || result.status === null || result.status > 1) {
      const diagnostic = readCliDiagnostic(result.stderr);
      if (diagnostic) return fail(env, io, diagnostic.message, diagnostic.fix, cliMs, diagnostic.docs);
      throw new Error(result.error?.message || result.stderr?.trim() || "Ebb CLI did not complete.");
    }
    outcome = JSON.parse(result.stdout) as Outcome;
    if (!Array.isArray(outcome.results) || !outcome.summary?.byStatus) throw new Error("Ebb CLI returned an invalid report.");
  } catch (error) {
    return fail(env, io, (error as Error).message, "Verify the input file, Node version and npm access, then rerun the Action.", cliMs);
  }

  // The initial published CLI can still be used by a preview ref while its JSON has no Action context.
  const labels = outcome.items?.map(({ purl, version }) => `${purl}@${version}`) ?? purls.split(/\r?\n/u);
  const findings = findingRows(outcome, labels);
  const summary = formatSummary(outcome, findings, asOf);
  writeSummary(env.GITHUB_STEP_SUMMARY, summary);
  io.stdout.write(summary);
  if (outcome.dataStatus?.stale) {
    io.stdout.write("::warning title=Ebb Data Stale::Lifecycle data is stale. Consider updating or pinning.\n");
  }

  if (failOnInput) io.stdout.write(`${failOnNotice}\n`);

  const annotated = new Set<string>();
  for (const finding of findings) {
    // One annotation per component and verdict. The summary contains the individual rules.
    const key = `${finding.label}\0${finding.status}`;
    if (annotated.has(key)) continue;
    annotated.add(key);
    if (finding.status === "error") {
      io.stdout.write(`::error title=Ebb Error::${annotationText(finding.label)}: ${annotationText(finding.message)}\n`);
    } else {
      const replacement = finding.replacement ? ` Replacement: ${finding.replacement}` : "";
      io.stdout.write(`${formatAnnotation(finding.status, finding.label, `Rule: ${finding.ruleId}.${replacement}`)}\n`);
    }
  }

  const statuses: Record<string, number> = { ...outcome.summary.byStatus, error: outcome.summary.errors };
  const worstStatus = Object.keys(levels).reverse().find((status) => (statuses[status] ?? 0) > 0) ?? "ok";
  const exitCode = shouldFail(worstStatus, failOn) ? 1 : 0;
  writeReport(env, {
    exitCode,
    components: outcome.summary.total,
    statuses,
    cliMs,
    summaryBytes: Buffer.byteLength(summary + "\n"),
    summaryFormatVersion: 1,
    unresolvedActionRefs: findings.filter((finding) => finding.knownSha).length,
  });
  return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runAction();
}
