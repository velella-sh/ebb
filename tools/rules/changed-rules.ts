import { assemble, shardPath } from "../build/registry-shards.js";
// Pull-request helper: finds the registry rules a diff touches, lints the changed registry files, and checks the
// behaviour cases (cases/*.json) those rules can change. The `Registry gates` check runs it on the diff, so the
// pull request shows what was checked and a rule that breaks fails the job with that rule named. With --all it lints
// every registry and checks every case.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { isDeepStrictEqual } from "node:util";
import { isExtensionCopy } from "../contracts/extension-copy.js";
import { type RegistryV2Rule, isCalendarSequence, REGISTRY_V2_SCHEMA_VERSION } from "../../src/registry.js";
import { lintRuleFiles, renderRuleLintText } from "../../src/rule-lint.js";
import type { RuleLintIssue, RuleLintResult } from "../../src/rule-lint.js";
import { checkCases, registryRules, renderCaseFailure } from "./rule-cases.js";
import type { RuleCaseResult } from "./rule-cases.js";
import { runRuleChecks } from "../rule-checks/index.js";
import type { RuleChange, RuleDocument } from "../rule-checks/index.js";
import { gateVersion } from "../rule-checks/gates.js";
import { readGateEvidence } from "../rule-checks/machine/recording.js";
import { machineGates } from "../rule-checks/machine/run.js";
import { gateTrailIssues, isAuxiliaryReviewChange, hasEarlierTrail } from "../rule-checks/trail.js";

/** Generated files that live beside the rule registries but are not rule registries. */
const GENERATED_REGISTRY_FILES = new Set(["registry/sources.lock.json", "registry/github-actions-shas.json"]);

/** The `base` of a run that checks every registry and every case. */
const ALL = "(all)";

export interface ChangedPaths {
  /** Changed files under `registry/`; the runner skips files whose schema is not a rule registry. */
  files: string[];
  /** Whether a case file changed, which makes every case run. */
  cases: boolean;
}

export interface ChangedRulesResult {
  base: string;
  /** Registry files that were linted, relative to the repository root. */
  files: string[];
  /** Rule ids added or changed, sorted. */
  rules: string[];
  lint: RuleLintResult;
  cases: RuleCaseResult;
  passed: boolean;
}

export interface ChangedRulesOptions {
  /** Ref the diff is taken against, usually `origin/main`; undefined checks every registry and every case. */
  base?: string;
  root?: string;
  /** When set, the Markdown job summary is appended to this file. */
  summaryPath?: string;
  /**
   * The release day, for a diff that spans a data release. Rules reviewed under an earlier gate version
   * are replayed on this day with today's captures, instead of needing a review by the current version.
   */
  releaseDay?: string;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Sorts object keys so a rule that only reorders its JSON is not reported as changed. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (isRecord(value)) {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

interface RegistryText {
  schemaVersion: unknown;
  rules: unknown[] | undefined;
}

/** A parsed registry, or undefined when the text is not JSON at all. */
function parseRegistry(text: string): RegistryText | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) return { schemaVersion: undefined, rules: undefined };
  return {
    schemaVersion: parsed.schemaVersion,
    rules: Array.isArray(parsed.rules) ? parsed.rules : undefined,
  };
}

function isRuleRegistry(parsed: RegistryText | undefined): parsed is RegistryText & { rules: unknown[] } {
  return parsed !== undefined && parsed.schemaVersion === REGISTRY_V2_SCHEMA_VERSION && parsed.rules !== undefined;
}

function ruleDocuments(parsed: RegistryText | undefined): Map<string, RuleDocument> {
  const documents = new Map<string, RuleDocument>();
  if (!isRuleRegistry(parsed)) return documents;
  for (const rule of parsed.rules) {
    if (isRecord(rule) && typeof rule.id === "string") documents.set(rule.id, rule as RuleDocument);
  }
  return documents;
}

/**
 * What a rule means. A source's retrieval date is evidence metadata: refreshing it does not change what the rule
 * judges, so it does not count as a change.
 */
function fingerprint(rule: UnknownRecord): string {
  if (!Array.isArray(rule.sources)) return stable(rule);
  const sources: unknown[] = rule.sources;
  return stable({
    ...rule,
    sources: sources.map((source) =>
      isRecord(source) ? Object.fromEntries(Object.entries(source).filter(([key]) => key !== "accessedAt")) : source,
    ),
  });
}

/** Paths in a diff that can affect rules: registry files and `cases/*.json`. */
export function classifyChangedPaths(paths: readonly string[]): ChangedPaths {
  const files = new Set<string>();
  let cases = false;
  for (const path of paths) {
    const normalized = path.replaceAll("\\", "/");
    const match = shardPath.exec(normalized);
    if (match) files.add("registry/" + match[1] + ".json");
    if (/^registry\/[^/]+\.json$/.test(normalized) && !GENERATED_REGISTRY_FILES.has(normalized)) files.add(normalized);
    if (/^cases\/[^/]+\.json$/.test(normalized)) cases = true;
  }
  return { files: [...files].sort(), cases };
}

/**
 * Rule ids added or changed between two versions of one registry file, sorted. A deleted rule is not
 * returned: there is nothing left to lint or test. An unreadable new file yields no ids; lint reports it.
 */
export function changedRuleIds(beforeText: string | undefined, afterText: string): string[] {
  return changedDocuments(beforeText, parseRegistry(afterText))
    .map(({ rule }) => rule.id)
    .sort((left, right) => left.localeCompare(right));
}

function changedDocuments(
  beforeText: string | undefined,
  after: RegistryText | undefined,
  moved: ReadonlyMap<string, RuleDocument> = new Map(),
): Array<Pick<RuleChange, "rule" | "before">> {
  const previous = ruleDocuments(beforeText === undefined ? undefined : parseRegistry(beforeText));
  return [...ruleDocuments(after).values()].flatMap((rule) => {
    const before = previous.get(rule.id);
    if (before !== undefined && fingerprint(before) === fingerprint(rule)) return [];
    // A rule moved verbatim from another registry file keeps its recorded review: only its ecosystem differs.
    const origin = before === undefined ? moved.get(rule.id) : undefined;
    if (origin !== undefined && fingerprint({ ...origin, ecosystem: rule.ecosystem }) === fingerprint(rule)) return [];
    return [{ rule, before }];
  });
}

/** Rules in the base version of every changed registry file, so a rule moved between files is recognised. */
function baseRules(base: string, paths: readonly string[], root: string): Map<string, RuleDocument> {
  const rules = new Map<string, RuleDocument>();
  for (const path of paths) {
    const text = baseText(base, path, root);
    if (text === undefined) continue;
    for (const [id, rule] of ruleDocuments(parseRegistry(text))) rules.set(id, rule);
  }
  return rules;
}

function sequence(rule: UnknownRecord): number {
  return isCalendarSequence(rule.calendarSequence) ? rule.calendarSequence : 0;
}

function calendarRevisionIssues(
  before: string | undefined,
  after: RegistryText & { rules: unknown[] },
  file: string,
): RuleLintIssue[] {
  const previous = before === undefined ? undefined : parseRegistry(before);
  if (!isRuleRegistry(previous)) return [];

  const byId = new Map(previous.rules.filter(isRecord).map((rule) => [rule.id, rule]));
  const issues: RuleLintIssue[] = [];
  for (const rule of after.rules) {
    if (!isRecord(rule) || typeof rule.id !== "string") continue;
    const old = byId.get(rule.id);
    if (!old) continue;
    const current = sequence(rule);
    const prior = sequence(old);
    if (
      current < prior ||
      (rule.deadline !== old.deadline && (old.deadline !== undefined || prior > 0) && current === prior)
    ) {
      issues.push({
        file,
        line: 1,
        ruleId: rule.id,
        message: "calendar sequence must increase when an existing deadline changes",
        hint: `Set calendarSequence to an integer greater than ${prior}.`,
      });
    }
  }
  return issues;
}

/** Paths changed between the merge base of `base` and `HEAD`, relative to the repository root and with `/`. */
export function changedPaths(base: string, root = process.cwd()): string[] {
  const output = execFileSync("git", ["diff", "--name-only", "-z", `${base}...HEAD`, "--"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  return output
    .split("\0")
    .filter((path) => path !== "")
    .map((path) => path.replaceAll("\\", "/"));
}

/** The base version of a changed file. A file added in the diff has none, so every head rule counts as new. */
function baseText(base: string, path: string, root: string): string | undefined {
  const name = path.slice("registry/".length, -5);
  const options = { cwd: root, encoding: "utf8" as const, maxBuffer: 16 * 1024 * 1024 };
  const files = execFileSync(
    "git",
    ["ls-tree", "-r", "--name-only", base, "--", "registry/shards/" + name + "/"],
    options,
  )
    .split("\n")
    .filter(Boolean);
  if (files.length)
    return assemble(
      name,
      new Map(files.map((file) => [file, execFileSync("git", ["show", base + ":" + file], options)])),
    );
  try {
    return execFileSync("git", ["show", `${base}:${path}`], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
  } catch {
    return undefined;
  }
}

export async function runChangedRules(options: ChangedRulesOptions): Promise<ChangedRulesResult> {
  const root = options.root ?? process.cwd();
  const base = options.base;
  const { files: candidates, cases: casesChanged } =
    base === undefined
      ? {
          files: (await readdir(join(root, "registry")))
            .map((name) => `registry/${name}`)
            .filter((path) => path.endsWith(".json") && !GENERATED_REGISTRY_FILES.has(path))
            .sort(),
          cases: true,
        }
      : classifyChangedPaths(changedPaths(base, root));

  const moved = base === undefined ? new Map<string, RuleDocument>() : baseRules(base, candidates, root);
  const files: string[] = [];
  const revisions: RuleLintIssue[] = [];
  const changed = new Set<string>();
  const checks: RuleChange[] = [];
  for (const path of candidates) {
    if (!existsSync(join(root, path))) continue; // A deleted registry file has no rules left to check.
    const head = await readFile(join(root, path), "utf8");
    const parsed = parseRegistry(head);
    if (parsed !== undefined && !isRuleRegistry(parsed)) continue; // Locks and other generated files.
    files.push(path);
    if (!isRuleRegistry(parsed)) continue;
    if (base === undefined) {
      for (const rule of ruleDocuments(parsed).values()) checks.push({ file: path, rule, before: rule });
    } else {
      const before = baseText(base, path, root);
      for (const change of changedDocuments(before, parsed, moved)) {
        changed.add(change.rule.id);
        checks.push({ file: path, ...change, ...(options.releaseDay ? { release: true } : {}) });
      }
      revisions.push(...calendarRevisionIssues(before, parsed, path));
    }
  }

  const rules = [...changed].sort((left, right) => left.localeCompare(right));
  const lint = await lintRuleFiles(files.map((path) => join(root, path)));
  const ruleChecks = await runRuleChecks(checks);
  lint.issues.push(...revisions, ...ruleChecks.issues);
  if (base !== undefined && checks.length) {
    const rules = await registryRules(root);
    const byId = new Map(rules.map((rule) => [rule.id, rule]));
    // A release can span many review dates. Share the captures and keep only one date’s indexes live.
    const byDate = new Map<string, RuleChange[]>();
    for (const change of checks) {
      const rule = byId.get(change.rule.id);
      if (!rule || isAuxiliaryReviewChange(change.before, rule)) continue;
      // A later refresh replaces the capture an earlier trail read, so that trail replays on the release day.
      const at =
        options.releaseDay && hasEarlierTrail(rule)
          ? options.releaseDay
          : (rule.provenance.checks?.find(({ tool }) => tool === gateVersion)?.at ?? rule.provenance.reviewedAt);
      const group = byDate.get(at) ?? [];
      group.push(change);
      byDate.set(at, group);
    }
    const evidence = byDate.size ? await readGateEvidence(root) : undefined;
    for (const [at, group] of byDate) {
      const run = await machineGates(root, rules, at, evidence);
      const originals = new Map<string, RegistryV2Rule>();
      for (const change of group) {
        const prior = change.before as unknown as RegistryV2Rule | undefined;
        const current = byId.get(change.rule.id);
        if (prior && current && isExtensionCopy(prior, current)) originals.set(current.id, prior);
      }
      const replay = originals.size
        ? await machineGates(
            root,
            rules.map((r) => originals.get(r.id) ?? r),
            at,
            evidence,
            baseText(base, "schemas/rule.v2.schema.json", root),
          )
        : undefined;
      for (const change of group) {
        const rule = byId.get(change.rule.id)!;
        const evaluated = run(rule, change.before !== undefined);
        const prior = originals.get(rule.id);
        if (prior && replay) {
          // Replaying both representations must reproduce every result, reason and evidence location.
          if (!isDeepStrictEqual(replay(prior, true), evaluated))
            lint.issues.push({
              file: change.file,
              line: 1,
              ruleId: rule.id,
              message: "Extension copy changed evidence replay",
              hint: "Check each promoted field against its original value.",
            });
        } else lint.issues.push(...gateTrailIssues(change, rule, evaluated));
      }
    }
  }
  lint.warnings.push(...ruleChecks.warnings);
  if (base !== undefined)
    lint.warnings = lint.warnings.filter(({ ruleId }) => ruleId !== undefined && changed.has(ruleId));
  const cases = await checkCases(root, base === undefined || casesChanged ? undefined : changed);
  const passed = lint.issues.length === 0 && cases.failures.length === 0;
  const result: ChangedRulesResult = {
    base: base ?? ALL,
    files,
    rules,
    lint,
    cases,
    passed,
  };
  if (options.summaryPath !== undefined)
    await writeFile(options.summaryPath, renderChangedRulesSummary(result), {
      flag: "a",
    });
  return result;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** What was checked, then the problems that name what broke and where. */
export function renderChangedRulesSummary(result: ChangedRulesResult): string {
  const lines = ["### Changed rules", ""];
  if (result.files.length === 0 && result.cases.checked === 0) {
    lines.push("No rule changed in this pull request.", "");
    return lines.join("\n");
  }
  lines.push(
    `Linted ${plural(result.files.length, "registry file")}; ${plural(result.rules.length, "rule")} added or changed; checked ${plural(result.cases.checked, "case")}.`,
    "",
  );
  if (result.rules.length > 0) {
    lines.push("| Rule | Lint |", "| --- | --- |");
    for (const ruleId of result.rules) {
      const lintFailed = result.lint.issues.some((issue) => issue.ruleId === ruleId);
      lines.push(`| \`${ruleId}\` | ${lintFailed ? "**fail**" : "pass"} |`);
    }
    lines.push("");
  }
  lines.push(result.passed ? "Everything passed." : "Some checks failed.", "");
  if (result.lint.issues.length > 0) {
    lines.push("#### Lint problems", "", "```text", renderRuleLintText(result.lint), "```", "");
  }
  if (result.lint.warnings.length > 0) {
    lines.push(
      "#### Lint warnings",
      "",
      "```text",
      ...result.lint.warnings.map(({ file, line, message, hint }) => `${file}:${line}: ${message}\n  hint: ${hint}`),
      "```",
      "",
    );
  }
  if (result.cases.failures.length > 0) {
    lines.push("#### Case problems", "", "```text", ...result.cases.failures.map(renderCaseFailure), "```", "");
  }
  return lines.join("\n");
}

export function renderChangedRulesText(result: ChangedRulesResult): string {
  if (result.files.length === 0 && result.cases.checked === 0) return "No rule changed in this pull request.";
  const lines =
    result.base === ALL
      ? []
      : [
          `Registry files: ${result.files.length === 0 ? "none" : result.files.join(", ")}`,
          `Changed rules: ${result.rules.length === 0 ? "none" : result.rules.join(", ")}`,
        ];
  if (result.files.length > 0) lines.push(renderRuleLintText(result.lint));
  lines.push(`Checked ${plural(result.cases.checked, "case")}, ${result.cases.failures.length} failed.`);
  for (const failure of result.cases.failures) lines.push(renderCaseFailure(failure));
  return lines.join("\n");
}

/** Names the rules, files and cases that broke, for the workflow log. */
export function failedNames(result: ChangedRulesResult): string[] {
  const names = new Set<string>();
  for (const issue of result.lint.issues) names.add(issue.ruleId ?? issue.file);
  for (const failure of result.cases.failures) names.add(`${failure.case.purl}@${failure.case.version}`);
  return [...names].sort((left, right) => left.localeCompare(right));
}

export async function main(argv: readonly string[]): Promise<number> {
  const options = new Map<string, string>();
  let all = false;
  let upstream = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (argument === "--upstream") {
      upstream = true;
      continue;
    }
    if (argument === "--all") {
      all = true;
      continue;
    }
    if (!["--base", "--summary"].includes(argument)) throw new Error(`Unknown argument "${argument}".`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${argument} needs a value.`);
    options.set(argument, value);
    index += 1;
  }
  let base = options.get("--base");
  if (upstream) {
    try {
      base = execFileSync("git", ["merge-base", "origin/main", "HEAD"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      // The Rules workflow supplies an explicit base for shallow CI checkouts.
      return 0;
    }
  }
  if ((base === undefined) === !all) throw new Error("Usage: changed-rules (--base <ref> | --all) [--summary <file>]");

  const summary = options.get("--summary");
  const changedOptions: ChangedRulesOptions = {};
  if (base !== undefined) changedOptions.base = base;
  if (summary !== undefined) changedOptions.summaryPath = summary;
  const result = await runChangedRules(changedOptions);
  process.stdout.write(`${renderChangedRulesText(result)}\n`);
  if (!result.passed) process.stderr.write(`Rule changes failed: ${failedNames(result).join(", ")}\n`);
  return result.passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(`${(error as Error).message}\n`);
      process.exit(2);
    },
  );
}
