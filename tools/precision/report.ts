import { metric } from "../metrics/header.js";
import { createCompatibilityReader, resolveEvidence, type CompatibilityTable } from "../../src/compat.js";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { registryRules } from "../rules/rule-cases.js";
import { sample, interval } from "./sample.js";
import { verifyRegistry, type Verdict } from "./verify-registry.js";
import { verifyScattered } from "./verify-scattered.js";
import { verifyVendor } from "./verify-vendor.js";
import { verifyFramework } from "./verify-frameworks.js";
import { verifyLines } from "./verify-lines.js";
import { verifyModels } from "./verify-models.js";
import { shape, verifyManual } from "./verify-manual.js";

/** checked = confirmed + disagreed. Reads only fields that every recorded audit has. */
export function checkCounts(groups: { size: number; disagreements: string[]; unverified: string[] }[]) {
  let sampled = 0,
    confirmed = 0,
    disagreed = 0;
  for (const g of groups) {
    sampled += g.size;
    confirmed += g.size - g.disagreements.length - g.unverified.length;
    disagreed += g.disagreements.length;
  }
  const checked = confirmed + disagreed;
  return {
    sampled,
    checked,
    confirmed,
    disagreed,
    coverage: sampled ? checked / sampled : null,
    correctness: checked ? confirmed / checked : null,
  };
}
export function summarize(importer: string, population: number, results: Map<string, Verdict>) {
  const ids = [...results.keys()],
    size = ids.length;
  const matching = (value: Verdict) => ids.filter((id) => results.get(id) === value);
  const successes = matching("agree").length;
  const disagreements = matching("disagree"),
    unverified = matching("unverified");
  return {
    ...checkCounts([{ size, disagreements, unverified }]),
    importer,
    population,
    ids,
    size,
    precision: size ? successes / size : 0,
    interval: size ? interval(successes, size) : [0, 1],
    disagreements,
    unverified,
  };
}
export type Report = {
  baseline?: Report;
  date: string;
  seed: string;
  totals?: ReturnType<typeof checkCounts>;
  groups: ReturnType<typeof summarize>[];
};

export interface EvidenceSampleCase {
  id: string;
  source: string;
  subject: string;
  version: string;
  runtime: string;
  runtimeVersion: string;
  expected?: "supported" | "not-supported" | "unknown" | "unresolved";
}

export interface EvidenceCounts {
  confirmations: number;
  disagreements: number;
  unverified: number;
}

export interface EvidenceSourceAccuracy {
  source: string;
  before: EvidenceCounts;
  after: EvidenceCounts;
}

function classify(expected: EvidenceSampleCase["expected"], status: string): keyof EvidenceCounts {
  if (!expected) return "unverified";
  if (status === expected) return "confirmations";
  if (status === "unknown" || status === "unresolved") return "unverified";
  return "disagreements";
}

/** Compare legacy declared-range answers with documented-only resolution on one fixed sample. */
export function measureEvidenceResolution(
  tables: CompatibilityTable | readonly CompatibilityTable[],
  sample: readonly EvidenceSampleCase[],
): EvidenceSourceAccuracy[] {
  const reader = createCompatibilityReader(Array.isArray(tables) ? tables : [tables]);
  const sources = [...new Set(sample.map((item) => item.source))].sort();
  return sources.map((source) => {
    const before: EvidenceCounts = { confirmations: 0, disagreements: 0, unverified: 0 };
    const after: EvidenceCounts = { confirmations: 0, disagreements: 0, unverified: 0 };
    for (const item of sample.filter((entry) => entry.source === source)) {
      const legacy = reader.supports(item.subject, item.version, item.runtime, item.runtimeVersion).status;
      const resolved = resolveEvidence(tables, {
        subject: item.subject,
        version: item.version,
        runtime: item.runtime,
        runtimeVersion: item.runtimeVersion,
        evidence: "documented",
      }).status;
      before[classify(item.expected, legacy)]++;
      after[classify(item.expected, resolved)]++;
    }
    return { source, before, after };
  });
}
const dir = "metrics/precision";
export async function history(): Promise<Report[]> {
  const files = (
    await readdir(dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    })
  )
    .filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f))
    .sort();
  return Promise.all(
    files.map(async (f) => {
      const report: Report = JSON.parse(await readFile(dir + "/" + f, "utf8"));
      if (f !== "2026-12-19.json") return report;
      const replay = await readFile(dir + "/recheck-0.2.7.json", "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      return replay ? { ...JSON.parse(replay), baseline: report } : report;
    }),
  );
}
async function read(url: string, attempt = 0): Promise<string> {
  const controller = new AbortController();
  // Archived copies are served far more slowly than the vendors' own pages.
  const timeout = setTimeout(() => controller.abort(), url.startsWith("https://web.archive.org/") ? 30_000 : 7000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    // The web archive limits bursts, and many rules cite it at once. A server error says nothing about the claim.
    if ((response.status === 429 && attempt < 4) || (response.status >= 500 && attempt < 2)) {
      await new Promise((resume) => setTimeout(resume, 5000 * 2 ** attempt));
      return read(url, attempt + 1);
    }
    if (!response.ok || Number(response.headers.get("content-length")) > 16_777_216) throw Error("Unavailable");
    return await response.text();
  } catch (error) {
    // Neither does a timeout or a dropped connection. The archive gets one retry: its timeout is already long.
    const retries = url.startsWith("https://web.archive.org/") ? 1 : 2;
    if ((error as Error).name === "Error" || attempt >= retries) throw error;
    return read(url, attempt + 1);
  } finally {
    clearTimeout(timeout);
  }
}
async function verify(rules: Awaited<ReturnType<typeof registryRules>>) {
  const archive = new Map<string, string>();
  const evidence = JSON.parse(await readFile("tools/rule-checks/evidence.json", "utf8"));
  const urls = new Set(rules.flatMap((r) => r.sources.flatMap((s) => [s.url, s.archiveUrl])));
  for (const { url, body, sha256 } of evidence.captures) {
    if (!urls.has(url) || !/^[a-f0-9]{64}$/.test(sha256)) continue;
    archive.set(url, body ?? gunzipSync(await readFile("tools/rule-checks/captures/" + sha256 + ".gz")).toString());
  }
  // Several product lines often share the same archive capture.
  const requests = new Map<string, Promise<string>>();
  const cached = (url: string) => {
    if (!url.startsWith("https://web.archive.org/")) return read(url);
    const response = requests.get(url) ?? read(url);
    requests.set(url, response);
    // A failed fetch must not decide every rule that cites the same page.
    response.catch(() => requests.delete(url));
    return response;
  };
  const queue = [...rules];
  const results = new Map<string, Verdict>();
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      for (let rule = queue.shift(); rule; rule = queue.shift()) {
        try {
          results.set(
            rule.id,
            (await verifyRegistry(rule, read)) ??
              (await verifyFramework(rule, read)) ??
              (await verifyLines(rule, read)) ??
              (await verifyScattered(rule, cached)) ??
              (await verifyModels(rule, read)) ??
              (await verifyManual(rule, cached)) ??
              (await verifyVendor(rule, archive, cached)),
          );
        } catch {
          results.set(rule.id, "unverified");
        }
      }
    }),
  );
  return results;
}
/** Replays the hand-written rules of an earlier report on the same ids, to show what a verifier change checks. */
async function replayManual(file: string) {
  const before = (JSON.parse(await readFile(file, "utf8")) as Report).groups.find((g) => g.importer === "manual")!;
  const rules = (await registryRules(".")).filter((rule) => before.ids.includes(rule.id));
  const results = await verify(rules);
  const after = summarize("manual", before.population, results);
  // Why each rule the earlier report could not check had no verifier: the shape of its source.
  const shapes: Record<string, string[]> = {};
  for (const rule of rules.filter((r) => before.unverified.includes(r.id))) (shapes[shape(rule)] ??= []).push(rule.id);
  const date = new Date().toISOString().slice(0, 10);
  await writeFile(
    dir + "/manual-" + date + ".json",
    JSON.stringify(metric({ date, replays: file, before: checkCounts([before]), after, shapes }), null, 2) + "\n",
  );
}
async function run() {
  if (process.argv[2] === "--manual") return replayManual(process.argv[3]!);
  const date = new Date().toISOString().slice(0, 10);
  const seed = "ebb-precision-" + Math.floor((Date.parse(date) - 4 * 86400000) / 604800000);
  await mkdir(dir, { recursive: true });
  const recheck = process.argv[2] === "--recheck";
  const week = recheck ? undefined : (await history()).find((r) => r.seed === seed);
  if (week && process.argv[2] !== "--refresh") return;
  const rules = await registryRules(".");
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  // A refresh reads the week's own sample again after the verifiers changed; it never draws a new one.
  const groups = week
    ? week.groups.map((g) => ({ ...g, rules: g.ids.flatMap((id) => byId.get(id) ?? []) }))
    : sample(rules, seed);
  const results = await verify(groups.flatMap((g) => g.rules));
  const report: Report = {
    date: week?.date ?? date,
    seed,
    groups: groups.map((g) =>
      summarize(g.importer, g.population, new Map(g.rules.map((r) => [r.id, results.get(r.id)!]))),
    ),
  };
  report.totals = checkCounts(report.groups);
  const file = recheck ? "recheck-0.2.7" : report.date;
  if (recheck) {
    const baseline: Report = JSON.parse(await readFile(dir + "/2026-12-19.json", "utf8"));
    if (
      baseline.seed !== seed ||
      baseline.groups.some(
        (b) =>
          JSON.stringify(b.ids) !==
          JSON.stringify(groups.find((g) => g.importer === b.importer)?.rules.map((r) => r.id)),
      )
    )
      throw Error("Different audit cohort");
  }
  await writeFile(dir + "/" + file + ".json", JSON.stringify(metric(report), null, 2) + "\n");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
