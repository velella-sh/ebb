import { buildRegistries } from "../build/registry-shards.js";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { registryRules } from "../rules/rule-cases.js";
import { matchingClaimReferences, type Capture } from "../rule-checks/machine/claim.js";
import { readGateEvidence, type GateEvidence } from "../rule-checks/machine/recording.js";
import { machineGates } from "../rule-checks/machine/run.js";
import { limitFor } from "../safety/budget.js";
import { runSafetyChecks } from "../safety/checks.js";
import { git } from "../safety/git.js";
import { inspect } from "./diff.js";

async function read(url: string) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok || !response.body) throw Error("Evidence unavailable");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 16777216) throw Error("Evidence too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}

export async function refresh(rules: Rule[], evidence: GateEvidence, today: string, download = read) {
  // Only exact HTTPS resources already reviewed on main may be contacted.
  const captures = new Map(evidence.captures.map((c) => [c.url, c]));
  const fresh = new Map<string, Capture>();
  for (const rule of rules) {
    for (const source of rule.sources) {
      for (const url of [source.url, source.archiveUrl]) {
        if (!url || fresh.has(url)) continue;
        if (!captures.has(url) || !url.startsWith("https://")) throw Error("Source needs review on main");
        const body = await download(url);
        const capture = { url, body, at: today, sha256: createHash("sha256").update(body).digest("hex") };
        fresh.set(url, capture);
        captures.set(url, capture);
      }
    }
  }
  for (const rule of rules) evidence.claims[rule.id] = matchingClaimReferences(rule, fresh);
  evidence.captures = [...captures.values()];
}

// Duplicate detection excludes the rule under review by object identity.
export function indexedRule(registry: Rule[], candidate: Rule) {
  const matches = registry.filter((r) => r.id === candidate.id);
  const rule = matches[0];
  if (matches.length !== 1 || !rule || !isDeepStrictEqual(rule, candidate)) throw Error("Registry mismatch");
  return rule;
}

export async function verify(submission: { files: ReturnType<typeof inspect> }, head: string) {
  const base = git(["rev-parse", "HEAD"]).trim();
  // Compare the complete artifact against Git objects, including modes and the full path list.
  if (!isDeepStrictEqual(inspect(base, head), submission.files)) throw Error("Artifact mismatch");
  const rules: Rule[] = [];
  const existing = new Set<string>();
  for (const file of submission.files) {
    if (
      file.removed.length ||
      file.added.length > limitFor("added", file.size) ||
      file.changed.length > limitFor("changed", file.size)
    )
      throw Error("Removal or change budget exceeded");
    for (const r of file.changed) existing.add(r.id);
    rules.push(...file.added, ...file.changed);
    writeFileSync(file.path, file.after);
  }
  if (!rules.length || new Set(rules.map((r) => r.id)).size !== rules.length)
    throw Error("Empty or duplicate submission");
  git(["add", "--", ...submission.files.map((f) => f.path)]);
  git(["-c", "user.name=Verifier", "-c", "user.email=verify@localhost", "commit", "-m", "Verify registry submission"]);
  buildRegistries(".");
  const checks = await runSafetyChecks(base, base);
  if (!Object.values(checks).every(Boolean)) throw Error("Registry safety checks failed");
  const today = new Date().toISOString().slice(0, 10);
  const evidence = await readGateEvidence(".");
  await refresh(rules, evidence, today);
  const registry = await registryRules(".");
  const evaluate = await machineGates(".", registry, today, evidence);
  for (const rule of rules) {
    for (const { entry } of evaluate(indexedRule(registry, rule), existing.has(rule.id)))
      if (entry.result !== "pass") throw Error("Live gate failed: " + entry.check);
  }
  return rules.map((r) => r.id);
}
