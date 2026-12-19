import { appendFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { gateVersion, previousGateVersions, evidenceGateNames } from "../../src/evidence-gates.js";
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { registryRules } from "../rules/rule-cases.js";
import { machineGates, type GateRun } from "../rule-checks/machine/run.js";
import { git } from "./git.js";

// The signed v0.2.5 reader shipped this exact registry across multiple gate versions.
// This bridge is used only for the first data release crossing the gate adoption boundary.
export const softwareSnapshot = "3bd1f2050f1f6c4ecf33bd7932a7009c2066dc0d";

function registryAt(ref: string) {
  const rules = new Map<string, Rule>();
  for (const file of git(["ls-tree", "--name-only", ref + ":registry"])
    .trim()
    .split("\n")) {
    if (!file.endsWith(".json")) continue;
    const doc = JSON.parse(git(["show", ref + ":registry/" + file]));
    if (doc.schemaVersion === "ebb.registry.v2") for (const rule of doc.rules) rules.set(rule.id, rule);
  }
  return rules;
}

export function replayProblems(rule: Rule, existing: boolean, results: GateRun[]) {
  const checks = rule.provenance.checks ?? [];
  const recorded = checks.filter((c) => [gateVersion, ...previousGateVersions].some((tool) => tool === c.tool));
  if (new Set(recorded.map((c) => c.tool + " " + c.at)).size !== 1) return ["missing or mixed gate run"];
  const problems: string[] = [];
  for (const check of evidenceGateNames(rule)) {
    const previous = recorded.filter((c) => c.check === check);
    const current = results.filter((r) => r.entry.check === check && r.entry.tool === gateVersion);
    if (
      previous.length !== 1 ||
      current.length !== 1 ||
      ((!existing || previous[0]!.result === "pass") && current[0]!.entry.result !== "pass")
    )
      problems.push(check);
  }
  if (
    checks.some((c) => c.tool.startsWith("ebb-gates-authority@") && c.result === "pass") &&
    !results.some((r) => r.entry.tool.startsWith("ebb-gates-authority@") && r.entry.result === "pass")
  )
    problems.push("authority");
  return problems;
}

export async function replaySnapshot(base: string, day: string, summary?: string) {
  const original = registryAt(base),
    snapshot = registryAt(softwareSnapshot);
  const rules = await registryRules(".");
  const evaluate = await machineGates(".", rules, day);
  const currentIds = new Set(rules.map((r) => r.id));
  const problems: string[] = [...snapshot.keys()]
    .filter((id) => !currentIds.has(id))
    .map((id) => id + " missing from release");
  let count = 0;
  for (const rule of rules) {
    // Changes since the signed snapshot go through the strict current-version diff check.
    if (!isDeepStrictEqual(rule, snapshot.get(rule.id))) continue;
    count++;
    const existing = original.has(rule.id);
    for (const issue of replayProblems(rule, existing, evaluate(rule, existing))) problems.push(rule.id + " " + issue);
  }
  const message =
    "Replayed " +
    count +
    " unchanged software snapshot rules. Gate regressions: " +
    problems.length +
    "\n" +
    problems.join("\n") +
    "\n";
  if (summary) await appendFile(summary, message);
  console.log(message);
  return count > 0 && !problems.length;
}
