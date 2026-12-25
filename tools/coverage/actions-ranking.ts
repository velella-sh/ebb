/**
 * Rank Actions by repository stars and list what each rule still needs to be `confirmed`.
 *
 *   node dist/tools/coverage/actions-ranking.js            replay the committed snapshot offline
 *   node dist/tools/coverage/actions-ranking.js --refresh  take a new star snapshot first (needs GH_TOKEN)
 *
 * GitHub publishes no usage count for an Action, so stars stand in for usage.
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { confidenceOf } from "../../src/confidence.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { isoDate } from "../importers/canonical.js";
import { liveContext } from "../importers/run.js";
import { actionSelectionPath, GITHUB_API, githubJson } from "../importers/selection/actions-top.js";
import { fetchJson } from "../importers/types.js";
import { metric } from "../metrics/header.js";
import { machineGates } from "../rule-checks/machine/run.js";

const SNAPSHOT = "tools/coverage/actions-usage.json";
const REPORT = "metrics/coverage/actions-ranking.json";
const ANSWERS = "tools/coverage/actions-no-event.json";
const UNCOVERED_LIMIT = 50;

export interface UsageSnapshot {
  measuredAt: string;
  stars: Record<string, number>;
}

type Rule = Pick<RegistryV2Rule, "id" | "purl" | "confidence">;

const actionOf = (purl: string) => /^pkg:github\/([^/]+\/[^/]+)$/.exec(purl)?.[1];
const byStars = <T extends { stars: number; action: string }>(a: T, b: T) =>
  b.stars - a.stars || a.action.localeCompare(b.action, "en");

export function rankActions(
  snapshot: UsageSnapshot,
  rules: readonly Rule[],
  missing: (rule: Rule) => Record<string, string>,
  answers: Record<string, string> = {},
) {
  const covered = new Map<string, Rule[]>();
  for (const rule of rules) {
    const action = actionOf(rule.purl);
    if (action) covered.set(action, [...(covered.get(action) ?? []), rule]);
  }
  const stars = (action: string) => snapshot.stars[action] ?? 0;
  const confirmed = rules.filter((rule) => confidenceOf(rule) === "confirmed").length;
  return {
    measuredAt: snapshot.measuredAt,
    usageProxy: "repository stars",
    rules: { total: rules.length, confirmed },
    covered: [...covered]
      .map(([action, own]) => ({
        action,
        stars: stars(action),
        rules: own
          .map((rule) => ({ id: rule.id, confidence: confidenceOf(rule), missing: missing(rule) }))
          .sort((a, b) => a.id.localeCompare(b.id, "en")),
      }))
      .sort(byStars),
    uncovered: Object.keys(snapshot.stars)
      .filter((action) => !covered.has(action))
      .map((action) => ({
        action,
        stars: stars(action),
        ...(answers[action] ? { noEvent: answers[action] } : {}),
      }))
      .sort(byStars)
      .slice(0, UNCOVERED_LIMIT),
  };
}

async function refresh(names: readonly string[]): Promise<UsageSnapshot> {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GitHub authentication is needed to refresh the usage snapshot.");
  const context = liveContext(new Date(), undefined, token);
  const stars: Record<string, number> = {};
  for (let offset = 0; offset < names.length; offset += 100) {
    const batch = names.slice(offset, offset + 100);
    const fields = batch.map((value, index) => {
      const [owner, name] = value.split("/");
      return `r${index}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { stargazerCount }`;
    });
    const { data } = await fetchJson<{ data?: Record<string, { stargazerCount: number } | null> }>(
      context,
      `${GITHUB_API}/graphql`,
      { ...githubJson, body: JSON.stringify({ query: `query { ${fields.join("\n")} }` }) },
    );
    if (!data) throw new Error("GitHub returned no star counts.");
    for (const [index, name] of batch.entries()) {
      const repository = data[`r${index}`];
      if (repository) stars[name] = repository.stargazerCount;
    }
  }
  return { measuredAt: isoDate(context.now), stars };
}

async function main(args: string[]) {
  const rules = (JSON.parse(await readFile("registry/github-actions.json", "utf8")) as { rules: RegistryV2Rule[] })
    .rules;
  if (args.includes("--refresh")) {
    const selection = JSON.parse(await readFile(actionSelectionPath, "utf8")) as { repositories: string[] };
    const names = new Set([...selection.repositories, ...rules.flatMap(({ purl }) => actionOf(purl) ?? [])]);
    await writeFile(SNAPSHOT, `${JSON.stringify(await refresh([...names].sort()), null, 2)}\n`);
  }
  const snapshot = JSON.parse(await readFile(SNAPSHOT, "utf8")) as UsageSnapshot;
  const gates = await machineGates(".", rules, snapshot.measuredAt);
  const { answers } = JSON.parse(await readFile(ANSWERS, "utf8")) as { answers: Record<string, string> };
  const missing = (rule: Rule) =>
    Object.fromEntries(
      gates(rule as RegistryV2Rule, true).flatMap(({ entry, reason }) =>
        entry.result === "pass" ? [] : [[entry.check, reason ?? "Evidence is not from an authoritative publisher"]],
      ),
    );
  const report = rankActions(snapshot, rules, missing, answers);
  await writeFile(REPORT, `${JSON.stringify(metric(report), null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  });
}
