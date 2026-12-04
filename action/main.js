#!/usr/bin/env node
/**
 * GitHub Action runner for @velella/ebb.
 *
 * Runs Ebb CLI check-all, produces GitHub Workflow annotations,
 * writes Markdown job summary to GITHUB_STEP_SUMMARY, and enforces fail-on threshold.
 */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");

const SEVERITY_LEVELS = {
  ok: 0,
  scheduled: 1,
  deprecated: 2,
  unsupported: 3,
  "end-of-life": 4,
  removed: 5,
  error: 6,
};

export function shouldFail(status, threshold = "deprecated") {
  if (threshold === "none" || threshold === "never") {
    return false;
  }
  const statusSev = SEVERITY_LEVELS[status] ?? 6;
  const threshSev = SEVERITY_LEVELS[threshold] ?? 2;
  return statusSev >= threshSev;
}

export function formatAnnotation(status, label, details) {
  const isErr = status !== "scheduled" && status !== "ok";
  const cmd = isErr ? "error" : "warning";
  const title = isErr ? "Ebb Lifecycle Finding" : "Ebb Lifecycle Notice";
  return `::${cmd} title=${title}::${label}: ${status} - ${details}`;
}

function writeSummary(summaryFile, text) {
  if (summaryFile && existsSync(dirname(summaryFile))) {
    try {
      appendFileSync(summaryFile, `${text}\n`, "utf8");
    } catch {
      // The result is still available in the job log.
    }
  }
}

function cliCommand(ref) {
  const builtCli = resolve(rootDir, "dist/src/cli.js");
  if (!ref) {
    if (!existsSync(builtCli)) {
      throw new Error("The local Ebb Action needs a build. Run npm ci and npm run build before uses: ./.");
    }
    return [process.execPath, builtCli];
  }

  const { version } = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8"));
  const exactTag = /^v\d+\.\d+\.\d+(?:[-+].+)?$/u.test(ref);
  const majorTag = /^v\d+$/u.test(ref);
  if ((exactTag && ref !== `v${version}`) || (majorTag && ref !== `v${version.split(".")[0]}`)) {
    throw new Error(`Action tag ${ref} does not match @velella/ebb@${version}. Use the matching released tag.`);
  }
  return ["npm", "exec", "--yes", "--ignore-scripts", `--package=@velella/ebb@${version}`, "--", "ebb"];
}

function runCli([command, ...prefix], args, options) {
  return spawnSync(command, [...prefix, ...args], { timeout: 120_000, ...options });
}

function runSbom(cli, file, output, env, io) {
  const result = runCli(cli, ["sbom", "enrich", "--out", output, "--", file], {
    encoding: "utf8",
    env,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0 || result.error) {
    io.stderr.write(`SBOM enrichment failed: ${JSON.stringify(result.error?.message || result.stderr?.trim() || "no result")}\n`);
    return 2;
  }

  const summary = JSON.parse(result.stdout);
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
}

export function runAction(env = process.env, io = { stdout: process.stdout, stderr: process.stderr }) {
  const purlsInput = (env.INPUT_PURLS || "").trim();
  const fileInput = (env.INPUT_FILE || "").trim();
  const sbom = (env.INPUT_SBOM || "").trim();
  const sbomOutput = (env.INPUT_SBOM_OUTPUT || "").trim();
  const asOf = (env.INPUT_AS_OF || "").trim();
  const failOn = (env.INPUT_FAIL_ON || "deprecated").trim().toLowerCase();
  const noHint = env.INPUT_NO_HINT === "true" || env.INPUT_NO_HINT === "1";
  const summaryFile = env.GITHUB_STEP_SUMMARY;

  let cli;
  try {
    cli = cliCommand(env.EBB_ACTION_REF);
  } catch (error) {
    io.stderr.write(`Error: ${error.message}\n`);
    return 2;
  }

  if (sbom) {
    if (purlsInput || fileInput) {
      io.stderr.write("Error: Use 'sbom' separately from 'purls' or 'file'.\n");
      return 2;
    }
    return runSbom(cli, sbom, sbomOutput || "ebb-enriched-sbom.json", env, io);
  }
  if (sbomOutput) {
    io.stderr.write("Error: 'sbom-output' requires 'sbom'.\n");
    return 2;
  }

  // Determine input content
  let targetFile = fileInput;
  if (!targetFile && purlsInput) {
    const tmpFile = resolve(tmpdir(), `ebb-action-input-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
    writeFileSync(tmpFile, purlsInput, "utf8");
    targetFile = tmpFile;
  }

  if (!targetFile) {
    io.stderr.write("Error: Either 'purls' or 'file' input must be provided to velella-sh/ebb action.\n");
    return 2;
  }

  // 1. Run CLI for JSON output
  const cliStarted = performance.now();
  const jsonArgs = ["check-all", targetFile, "--json"];
  if (asOf) jsonArgs.push("--as-of", asOf);
  if (noHint) jsonArgs.push("--no-hint");

  const jsonProc = runCli(cli, jsonArgs, {
    encoding: "utf8",
    env: { ...env, NO_COLOR: "1" },
  });

  if (jsonProc.error) {
    io.stderr.write(`Failed to execute Ebb CLI: ${jsonProc.error.message}\n`);
    return 2;
  }

  let outcome;
  try {
    outcome = JSON.parse(jsonProc.stdout);
  } catch (err) {
    io.stderr.write(`Error parsing Ebb CLI output: ${jsonProc.stdout}\n${jsonProc.stderr}\n`);
    return 2;
  }

  // 2. Run CLI for Markdown output (Job Summary)
  const mdArgs = ["check-all", targetFile, "--format", "markdown"];
  if (asOf) mdArgs.push("--as-of", asOf);
  if (noHint) mdArgs.push("--no-hint");

  const mdProc = runCli(cli, mdArgs, {
    encoding: "utf8",
    env: { ...env, NO_COLOR: "1" },
  });

  const markdownSummary = mdProc.stdout || "";

  writeSummary(summaryFile, markdownSummary);

  // 3. Print human text or markdown to action log
  io.stdout.write(markdownSummary);

  if (markdownSummary.includes("⚠️ **Warning:** Lifecycle data is")) {
    io.stdout.write("::warning title=Ebb Data Stale::Lifecycle data is stale. Consider updating or pinning.\n");
  }

  // 4. Emit GitHub Workflow annotations
  let worstStatus = "ok";
  if (outcome.summary) {
    if (outcome.summary.errors > 0) worstStatus = "error";
    else if (outcome.summary.byStatus?.removed > 0) worstStatus = "removed";
    else if (outcome.summary.byStatus?.["end-of-life"] > 0) worstStatus = "end-of-life";
    else if (outcome.summary.byStatus?.unsupported > 0) worstStatus = "unsupported";
    else if (outcome.summary.byStatus?.deprecated > 0) worstStatus = "deprecated";
    else if (outcome.summary.byStatus?.scheduled > 0) worstStatus = "scheduled";
  }

  if (Array.isArray(outcome.results)) {
    for (const res of outcome.results) {
      if (res.status === "error") {
        io.stdout.write(`::error title=Ebb Error::[item ${res.index}] ${res.message}\n`);
      } else if (res.status && res.status !== "ok") {
        const matches = res.matches || [];
        const rep = matches.find((m) => m.replacement)?.replacement;
        const repText = rep ? ` Replacement: ${rep}` : "";
        const ruleIds = matches.map((m) => m.ruleId).join(", ");
        const detail = `Rule: ${ruleIds}.${repText}`;
        const label = res.purl ? `${res.purl}@${res.version || ""}` : "Component";
        io.stdout.write(`${formatAnnotation(res.status, label, detail)}\n`);
      }
    }
  }

  const exitCode = shouldFail(worstStatus, failOn) ? 1 : 0;
  if (env.GITHUB_OUTPUT) {
    const report = {
      exitCode,
      components: outcome.summary.total,
      statuses: { ...outcome.summary.byStatus, error: outcome.summary.errors },
      cliMs: Math.round(performance.now() - cliStarted),
      summaryBytes: Buffer.byteLength(markdownSummary + "\n"),
    };
    appendFileSync(env.GITHUB_OUTPUT, `report=${JSON.stringify(report)}\n`, "utf8");
  }
  return exitCode;
}

const isMain =
  import.meta.url === `file://${process.argv[1]}` ||
  (process.argv[1] && process.argv[1].endsWith("/action/main.js"));

if (isMain) {
  const code = runAction(process.env, { stdout: process.stdout, stderr: process.stderr });
  process.exitCode = code;
}
