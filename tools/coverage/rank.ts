import { metric } from "../metrics/header.js";
// Rank checkout gaps by urgency, linked open issues and cited primary evidence.
// A known boundary contributes 366 - min(365, max(0, UTC days until it)).
// Add 10 per distinct linked open issue (up to 10 issues) and 1 for an evidence URL.
// A stale review is already due. Month-only or absent dates get no urgency points.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { BUNDLED_ECOSYSTEMS } from "../../src/data/ecosystems.js";
import { purlIdentity } from "../../src/purl.js";
import { ruleCoversLineRange } from "../../src/rule-versions.js";
import { DEFAULT_MAX_REVIEW_AGE_DAYS, isIsoDate, type RegistryV2, validateRegistryV2 } from "../../src/registry.js";
import { extractCandidateRuleId } from "../importers/candidate-issues.js";
import { diffDrafts, loadAcknowledged, type Acknowledged } from "../importers/diff.js";
import type { DraftRegistry } from "../importers/types.js";
import { issueField } from "../contrib/new-product-triage.js";
import { buildGaps, type Gap, type ProductRequest, type SourceHealth } from "./gaps.js";
import type { ExpectedLine, ExpectedRuntime } from "./runtimes.js";
import { loadExpectedRuntimes } from "./runtimes.js";
import { newestTopPackages, TOP_PACKAGES_DIRECTORY, type TopPackageMetrics } from "./top-packages.js";

type Batch = "gaps-to-rules-4" | "gaps-to-rules-5" | "gaps-to-rules-6" | "gaps-to-rules-7";
type RankKind = Gap["kind"] | "inventory" | "importer-candidate";
interface Issue {
  number: number;
  body: string | null;
  state: string;
}
interface InventoryGap {
  key: string;
  component: string;
  reason: string;
  evidence: string;
  boundary?: string;
  registry?: string;
  batch?: Batch;
  requestNumbers?: number[];
  coveredBy?: { vers: string; event: RegistryV2["rules"][number]["event"]; deadline?: string };
}
interface RankedInput extends Omit<Gap, "kind"> {
  kind: RankKind;
  boundary?: string | undefined;
  registry?: string | undefined;
  batch?: Batch | undefined;
  draftFile?: string;
  requestNumbers?: number[];
}
export interface RankInputs {
  asOf: string;
  registries: RegistryV2[];
  runtimes: ExpectedRuntime[];
  sources: ReadonlyMap<string, SourceHealth>;
  drafts: { file: string; draft: DraftRegistry }[];
  inventory: InventoryGap[];
  acknowledged: Acknowledged;
  baseline: Pick<Gap, "kind" | "key">[];
  requests?: ProductRequest[] | undefined;
  issues?: Issue[] | undefined;
  topPackages?: TopPackageMetrics | undefined;
}
const candidateRegistries = new Set(["php", "go", "serverless", "terraform"]);
const gapKey = ({ kind, key }: { kind: RankKind; key: string }) => `${kind}:${key}`;
const identity = (value: string) => {
  try {
    return purlIdentity(value);
  } catch {
    return undefined;
  }
};

export function rankGaps(input: RankInputs) {
  if (!isIsoDate(input.asOf)) throw new Error("Coverage ranking requires --as-of YYYY-MM-DD.");
  const rules = input.registries.flatMap(({ rules }) => rules);
  const registries = new Map(input.registries.map((registry) => [registry.ecosystem, registry]));
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const openIssues = new Set([
    ...(input.requests ?? []).map(({ number }) => number),
    ...(input.issues ?? []).filter(({ state }) => state.toLowerCase() === "open").map(({ number }) => number),
  ]);
  const requestsByPurl = new Map<string, number[]>();
  for (const request of input.requests ?? []) {
    const product = identity(issueField(request.body ?? "", "Package URL (purl)").replace(/^`(.*)`$/su, "$1"));
    if (!product) continue;
    const numbers = requestsByPurl.get(product) ?? [];
    numbers.push(request.number);
    requestsByPurl.set(product, numbers);
  }
  const candidatesById = new Map<string, number[]>();
  for (const issue of input.issues ?? []) {
    const id = issue.state.toLowerCase() === "open" && extractCandidateRuleId(issue.body ?? "");
    if (!id) continue;
    const numbers = candidatesById.get(id) ?? [];
    numbers.push(issue.number);
    candidatesById.set(id, numbers);
  }

  const all = buildGaps({
    asOf: input.asOf,
    rules,
    runtimes: input.runtimes,
    freshness: Object.fromEntries(
      input.registries.map((reg) => [reg.ecosystem, reg.freshness?.maxReviewAgeDays ?? DEFAULT_MAX_REVIEW_AGE_DAYS]),
    ),
    sources: input.sources,
    requests: input.requests,
    topPackages: input.topPackages,
  }).entries;
  const currentKeys = new Set(all.map(gapKey));
  const unmatchedBaseline = input.baseline.filter((gap) => !currentKeys.has(gapKey(gap)));
  const infrastructure = new Map<string, { runtime: ExpectedRuntime; line: ExpectedLine }>(
    input.runtimes
      .filter((runtime) => runtime.registry === "infrastructure.json")
      .flatMap((runtime) =>
        runtime.lines.map((line) => [`${runtime.runtime}/${line.id}/`, { runtime, line }] as const),
      ),
  );
  const ranked: RankedInput[] = [];
  for (const gap of all) {
    if (gap.kind === "text-successor" || gap.kind === "flagged-top-package") continue;
    if (gap.kind === "runtime-line") {
      const entry = infrastructure.get(gap.key.slice(0, gap.key.lastIndexOf("/") + 1));
      if (entry)
        ranked.push({
          ...gap,
          component: entry.runtime.purl,
          boundary: entry.line.end?.date,
          registry: "infrastructure.json",
        });
    } else if (gap.kind === "stale-rule") {
      const rule = byId.get(gap.key)!;
      ranked.push({ ...gap, registry: `${rule.ecosystem}.json`, batch: "gaps-to-rules-7" });
    } else ranked.push(gap);
  }

  for (const entry of input.inventory) {
    const purl = identity(entry.component);
    if (
      purl &&
      entry.coveredBy &&
      rules.some(
        (rule) =>
          purlIdentity(rule.purl) === purl &&
          rule.event === entry.coveredBy?.event &&
          rule.deadline === entry.coveredBy.deadline &&
          ruleCoversLineRange(rule.vers, entry.coveredBy.vers),
      )
    )
      continue;
    ranked.push({ kind: "inventory", ...entry });
  }

  for (const { file, draft } of input.drafts) {
    const registry = registries.get(draft.ecosystem);
    if (!registry) throw new Error(`Unknown registry for ${file}: ${draft.ecosystem}`);
    if (draft.ecosystem === "npm" || draft.ecosystem === "pypi") continue;
    for (const rule of diffDrafts(draft, registry, input.acknowledged).added) {
      if (rule.purl.startsWith("pkg:pypi/") || rule.purl.startsWith("pkg:npm/")) continue;
      const evidence = rule.sources[0]?.url;
      ranked.push({
        kind: "importer-candidate",
        key: `${draft.importer}:${rule.id}`,
        ruleId: rule.id,
        component: rule.purl,
        reason: `${rule.event} · ${rule.vers}`,
        boundary: rule.deadline,
        registry: `${draft.ecosystem}.json`,
        ...(draft.ecosystem === "database"
          ? { batch: "gaps-to-rules-4" as const }
          : draft.ecosystem === "dotnet"
            ? { batch: "gaps-to-rules-5" as const }
            : candidateRegistries.has(draft.ecosystem)
              ? { batch: "gaps-to-rules-6" as const }
              : {}),
        ...(evidence ? { evidence } : {}),
        draftFile: file,
        requestNumbers: candidatesById.get(rule.id) ?? [],
      });
    }
  }

  const unique = new Map<string, RankedInput>();
  for (const gap of ranked) unique.set(gapKey(gap), gap);
  const rows = [...unique.values()]
    .map((gap) => {
      const requests = new Set([
        ...(gap.requestNumbers ?? []).filter((number) => openIssues.has(number)),
        ...(requestsByPurl.get(identity(gap.component) ?? "") ?? []),
      ]);
      const days = isIsoDate(gap.boundary) ? (Date.parse(gap.boundary) - Date.parse(input.asOf)) / 86_400_000 : null;
      return {
        ...gap,
        daysToBoundary: days,
        requestNumbers: [...requests].sort((a, b) => a - b),
        score:
          (gap.kind === "stale-rule" ? 366 : days === null ? 0 : 366 - Math.min(365, Math.max(0, days))) +
          Math.min(10, requests.size) * 10 +
          Number(Boolean(gap.evidence)),
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.daysToBoundary ?? Infinity) - (b.daysToBoundary ?? Infinity) ||
        gapKey(a).localeCompare(gapKey(b), "en"),
    );
  const top = rows.filter((gap) => gap.batch && gap.registry && gap.evidence).slice(0, 20);
  return {
    asOf: input.asOf,
    baseline: input.baseline.length,
    absentFromCheckout: unmatchedBaseline.length,
    baselineGapsAbsentFromCheckout: unmatchedBaseline,
    checkoutGaps: all.length,
    rows,
    top,
  };
}

const readJson = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, "utf8")) as T;
async function main(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      "as-of": { type: "string" },
      baseline: { type: "string" },
      checkout: { type: "string" },
      requests: { type: "string" },
      issues: { type: "string" },
      out: { type: "string" },
      top: { type: "string" },
    },
  });
  const asOf = values["as-of"];
  if (!isIsoDate(asOf) || !values.baseline)
    throw new Error(
      "Usage: rank --as-of DAY --baseline FILE [--requests FILE] [--issues FILE] [--out FILE] [--top FILE]",
    );
  const registryFiles = BUNDLED_ECOSYSTEMS.map((ecosystem) => `${ecosystem}.json`);
  const draftFiles = (await readdir("tests/fixtures/importer-reviews")).filter((file) => file.endsWith(".json")).sort();
  const lock = await readJson<{ sources: Record<string, { checkedAt: string; status: string; archiveUrl?: string }> }>(
    "registry/sources.lock.json",
  );
  const result = rankGaps({
    asOf,
    registries: await Promise.all(
      registryFiles.map(async (file) => validateRegistryV2(await readJson(join("registry", file)))),
    ),
    sources: new Map(
      Object.entries(lock.sources)
        .filter(([, entry]) => isIsoDate(entry.checkedAt) && entry.checkedAt <= asOf)
        .map(([url, entry]) => [url, { status: entry.status, archived: Boolean(entry.archiveUrl) }]),
    ),
    runtimes: await loadExpectedRuntimes(),
    drafts: await Promise.all(
      draftFiles.map(async (file) => ({
        file,
        draft: await readJson<DraftRegistry>(join("tests/fixtures/importer-reviews", file)),
      })),
    ),
    inventory: await readJson<InventoryGap[]>("tools/coverage/inventory-gaps.json"),
    acknowledged: await loadAcknowledged(),
    baseline: (await readJson<{ gaps: { entries: Gap[] } }>(values.baseline)).gaps.entries,
    requests: values.requests ? await readJson<ProductRequest[]>(values.requests) : undefined,
    issues: values.issues ? await readJson<Issue[]>(values.issues) : undefined,
    topPackages: await newestTopPackages(TOP_PACKAGES_DIRECTORY, asOf),
  });
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  if (values.out) await writeFile(values.out, json(result));
  else process.stdout.write(json(result));
  if (values.top)
    await writeFile(
      values.top,
      json(metric({ asOf, checkout: values.checkout, ranked: result.rows.length, rows: result.top })),
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
