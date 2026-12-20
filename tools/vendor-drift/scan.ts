import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { fetchObservation, isBotChallenge, loadRegistries } from "../sources/check-sources.js";
import type { SourceLock } from "../sources/check-sources.js";
import { compare, type Drift } from "./compare.js";
import { sameClaim } from "../importers/adopt.js";
import { modelDrafts, modelSources, type ModelProvider } from "../importers/ai-models.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { contentFingerprint } from "./content.js";
import { type Locator, type Locators, dateLocators, validateLocators } from "./locator.js";
import { documentKey } from "./propose.js";

export interface ScanState {
  month: string;
  hashes: Record<string, string>;
}

export interface ScanResult {
  source: string;
  hash?: string;
  errors: string[];
  drift: Drift[];
  result: "unchanged" | "checked" | "review";
}

async function readVendor(source: string): Promise<{ content: string; error: string }> {
  // Sequential requests and a one-second pause avoid bursts against shared hosts.
  const observation = await fetchObservation(source, 15_000, 2, undefined, true, undefined, fetch, 2_097_152);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  if (observation.status !== 200 || isBotChallenge(observation) || !observation.contentSnippet) {
    return { content: "", error: `Cannot verify source (${observation.error ?? `HTTP ${observation.status}`})` };
  }
  return { content: observation.contentSnippet, error: "" };
}

export async function readPolicies(selectors: readonly Locator[], fixtures?: string): Promise<Map<string, string>> {
  const sources = new Set(
    selectors.flatMap((locator) =>
      locator.kind === "text-near" && locator.policySource ? [locator.policySource] : [],
    ),
  );
  const policies = new Map<string, string>();
  for (const source of sources) {
    const content = fixtures
      ? await readFile(join(fixtures, `${documentKey(source)}.txt`), "utf8")
      : (await readVendor(source)).content;
    policies.set(source, content);
  }
  return policies;
}

/** Compare complete model rows before an amendment can enter the normal importer review. */
export function modelNoticeChanges(
  provider: ModelProvider,
  content: string,
  day: string,
  recorded: readonly RegistryV2Rule[],
) {
  const { rules, notes } = modelDrafts(provider, content, day);
  if (!rules.length) return notes;
  const previous = new Map(recorded.map((rule) => [rule.id, rule]));
  const seen = new Set(rules.map(({ id }) => id));
  const errors = [...notes];
  for (const draft of rules) {
    const rule = previous.get(draft.id);
    if (!rule) {
      errors.push(`New model notice: ${draft.id}`);
    } else if (
      !sameClaim(rule, draft) ||
      rule.estimated !== draft.estimated ||
      !isDeepStrictEqual(rule.replacements, draft.replacements) ||
      !isDeepStrictEqual(rule.noSuccessor, draft.noSuccessor) ||
      rule.noDeadline?.reason !== draft.noDeadline?.reason ||
      !isDeepStrictEqual(rule["x-model-notice"], draft["x-model-notice"])
    ) {
      errors.push(`Changed model notice: ${draft.id}`);
    }
  }
  for (const rule of recorded) {
    if (!seen.has(rule.id)) errors.push(`Model notice no longer present: ${rule.id}`);
  }
  return errors;
}

async function scanModelNotices(day: string, rules: Iterable<RegistryV2Rule>, fixtures?: string) {
  const results: ScanResult[] = [];
  const modelRules = [...rules].filter(({ ecosystem }) => ecosystem === "ai-models");
  for (const [provider, { url: source }] of Object.entries(modelSources)) {
    const recorded = modelRules.filter(({ sources }) => sources.some(({ url }) => url === source));
    if (!recorded.length) continue;
    let content: string;
    if (fixtures) {
      try {
        content = await readFile(join(fixtures, `${documentKey(source)}.txt`), "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw error;
      }
    } else {
      const observation = await readVendor(source);
      if (!observation.content) {
        results.push({ source, errors: [observation.error], drift: [], result: "review" });
        continue;
      }
      content = observation.content;
    }
    const errors = modelNoticeChanges(provider as ModelProvider, content, day, recorded);
    // Model changes can alter scope, state and successor together. The date-only writer cannot apply them.
    results.push({
      source,
      hash: contentFingerprint(content),
      errors,
      drift: [],
      result: errors.length ? "review" : "checked",
    });
  }
  return results;
}

export async function scan(state: ScanState, day: string, fixtures?: string): Promise<ScanResult[]> {
  const registries = await loadRegistries("registry");
  const rules = new Map(registries.flatMap(({ registry }) => registry.rules.map((rule) => [rule.id, rule])));
  const locators = JSON.parse(await readFile("tools/vendor-drift/locators.json", "utf8")) as Locators;
  validateLocators(locators, [...rules.values()]);
  const lock = JSON.parse(await readFile("registry/sources.lock.json", "utf8")) as SourceLock;
  const results: ScanResult[] = [];
  for (const [source, selectors] of Object.entries(dateLocators(locators))) {
    let content: string;
    if (fixtures) {
      try {
        content = await readFile(join(fixtures, `${documentKey(source)}.txt`), "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw error;
      }
    } else {
      const observation = await readVendor(source);
      if (!observation.content) {
        results.push({ source, errors: [observation.error], drift: [], result: "review" });
        continue;
      }
      content = observation.content;
    }
    const policies = await readPolicies(selectors, fixtures);
    const hash = contentFingerprint([content, ...policies.values()].join("\n"));
    const previous = state.hashes[source] ?? lock.sources[source]?.contentHash;
    if (state.month === day.slice(0, 7) && hash === previous) {
      results.push({ source, hash, errors: [], drift: [], result: "unchanged" });
      continue;
    }
    const evidence = compare(content, selectors, rules, policies);
    const errors = evidence.errors.map(({ target, error }) => `${target.ruleId} (${target.line}) — ${error}`);
    results.push({
      source,
      hash,
      errors,
      drift: evidence.drift,
      result: errors.length || evidence.drift.length ? "review" : "checked",
    });
  }
  return [...results, ...(await scanModelNotices(day, rules.values(), fixtures))];
}

if (process.argv[1]?.endsWith("vendor-drift/scan.js")) {
  const { values } = parseArgs({
    options: { state: { type: "string" }, out: { type: "string" }, fixtures: { type: "string" } },
  });
  const state = values.state
    ? (JSON.parse(await readFile(values.state, "utf8")) as ScanState)
    : { month: "", hashes: {} };
  const day = new Date().toISOString().slice(0, 10);
  const results = await scan(state, day, values.fixtures);
  if (!values.out) throw new Error("--out is required");
  await writeFile(values.out, `${JSON.stringify({ day, state, results }, null, 2)}\n`);
}
