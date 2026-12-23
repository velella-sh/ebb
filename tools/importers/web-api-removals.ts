/**
 * Web API removals per browser and execution context, from a frozen list of exact vendor statements.
 * A release without a statement stays unknown, and a trial or flag never becomes a removal.
 *
 *   node dist/tools/importers/web-api-removals.js            replay the recording and rewrite coverage
 *   node dist/tools/importers/web-api-removals.js --record   read the vendors again and add missing rules
 *   node dist/tools/importers/web-api-removals.js --check    fail when a live vendor page lost a statement
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { RegistryV2Rule } from "../../src/registry.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { archiveCapture, liveContext, liveFinalUrl } from "./kit/http.js";
import { readRecording, replayContext } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/web-api-removals.json";
export const RECORDING_PATH = "tests/importers/recordings/web-api-removals/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/web-api-removals/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/web-api-removals.json";
export const SHARD_PATH = "registry/shards/infrastructure/07-web-apis.json";
const CASES_PATH = "cases/infrastructure.json";
export const WEB_API_PREFIX = "pkg:generic/web-api/";

export interface Candidate {
  browser: "chrome" | "firefox" | "safari";
  context: "window" | "worker";
  symbol: string;
  stage: "announced" | "disabled-by-default" | "removed";
  release: string;
  /** The release in which the vendor documents bringing the symbol back. */
  restored?: string;
  source: string;
  quote: string;
  /** A successor the vendor names on the same page. */
  successor?: { symbol: string; quote: string };
}

export interface WebApiSelection {
  schemaVersion: "ebb.web-api-removals.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  sources: Record<string, { url: string; title: string; archiveUrl?: string }>;
  candidates: Candidate[];
  unresolved: { key: string; reason: string }[];
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

const sha256 = (data: string) => createHash("sha256").update(data).digest("hex");
export function selectionDigest({ digest: _digest, ...core }: WebApiSelection) {
  return sha256(JSON.stringify(core));
}
export const candidateKey = ({ browser, context, symbol }: Candidate) => `${browser}/${context}/${symbol}`;
const vendors = { chrome: "Google", firefox: "Mozilla", safari: "Apple" };
const names = { chrome: "Chrome", firefox: "Firefox", safari: "Safari" };

/** The page's prose as one line. Apple publishes its notes as a JSON tree. */
export function pageText(body: string): string {
  if (!body.startsWith("{")) return body.replace(/\s+/gu, " ");
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node !== "object" || node === null) return;
    const { type, inlineContent, text } = node as { type?: string; inlineContent?: unknown; text?: string };
    if (type === "paragraph" && Array.isArray(inlineContent))
      out.push(inlineContent.map((part: { text?: string; code?: string }) => part.text ?? part.code ?? "").join(""));
    else if (type === "text" && text) out.push(text);
    else Object.values(node).forEach(walk);
  };
  const { abstract, primaryContentSections } = JSON.parse(body) as Record<string, unknown>;
  walk([abstract, primaryContentSections]);
  return out.join(" ").replace(/\s+/gu, " ");
}

/** The sentence that ties a page to its release, with the release day when the vendor states one. */
function releaseStatement({ browser, release }: Candidate, text: string) {
  const version = release.replace(".", "\\.");
  const pattern = {
    firefox: `Firefox ${version} was released on \\[?([A-Z][a-z]+ \\d{1,2}, \\d{4})`,
    safari: `Released ([A-Z][a-z]+ \\d{1,2}, \\d{4}) — ${version} `,
    chrome: `Deprecations and removals in Chrome ${version}\\b`,
  }[browser];
  const found = new RegExp(pattern, "u").exec(text);
  if (!found) throw new ImporterError(`The page does not identify ${names[browser]} ${release}.`);
  const day = found[1] && isoDate(new Date(`${found[1]} UTC`));
  return { statement: found[0], day };
}

/** One rule from one statement, or a refusal. */
export function draftRule(candidate: Candidate, body: string) {
  const { browser, context, symbol, stage, release, restored, quote, successor } = candidate;
  const text = pageText(body);
  if (!text.includes(quote)) throw new ImporterError(`Missing vendor statement for ${candidateKey(candidate)}.`);
  if (!quote.includes(symbol.split(".").at(-1)!))
    throw new ImporterError(`The statement does not name ${candidateKey(candidate)}.`);
  const removed = stage === "removed";
  if (removed && /\b(?:trial|flag|preference|by default|nightly|preparation)\b/iu.test(quote))
    throw new ImporterError(`A trial or flag cannot prove the removal of ${candidateKey(candidate)}.`);
  if (successor && !(text.includes(successor.quote) && successor.quote.includes(successor.symbol.split(".").at(-1)!)))
    throw new ImporterError(`Missing successor statement for ${candidateKey(candidate)}.`);
  const { day } = releaseStatement(candidate, text);
  const what = { announced: "deprecates", "disabled-by-default": "disables by default", removed: "removes" }[stage];
  const event = removed ? "removed" : "deprecated";
  return {
    id: `web-api.${browser}.${context}.${symbol.replaceAll(".", "-").toLowerCase()}.${event}`,
    ecosystem: "infrastructure",
    purl: `${WEB_API_PREFIX}${browser}/${context}/symbol/${symbol}`,
    vers: `vers:intdot/>=${release}${restored ? `|<${restored}` : ""}`,
    event,
    title: `${names[browser]} ${release} ${what} ${symbol}`,
    summary: `${vendors[browser]} documents that ${names[browser]} ${release} ${what} ${symbol} in the ${context} context.`,
    severity: removed ? "high" : "medium",
    ...(successor
      ? {
          replacements: [
            {
              purl: `${WEB_API_PREFIX}${browser}/${context}/symbol/${successor.symbol}`,
              name: successor.symbol,
              kind: "alternative" as const,
            },
          ],
        }
      : {}),
    ...(day ? { deadline: day } : {}),
  } as const;
}

export function collect(selection: WebApiSelection, bodies: ReadonlyMap<string, string>) {
  return selection.candidates.map((candidate) => {
    const body = bodies.get(selection.sources[candidate.source]!.url);
    if (body === undefined) throw new ImporterError(`Missing response for ${candidate.source}.`);
    return { candidate, claim: draftRule(candidate, body) };
  });
}

let pinned: WebApiSelection | undefined;
/** The evidence gate: a rule passes only when its cited capture still carries the frozen statement. */
export function webApiClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, { body: string }>) {
  if (!rule.purl.startsWith(WEB_API_PREFIX)) return;
  pinned ??= JSON.parse(
    readFileSync(new URL(`../../../${SELECTION_PATH}`, import.meta.url), "utf8"),
  ) as WebApiSelection;
  for (const candidate of pinned.candidates) {
    const source = pinned.sources[candidate.source]!;
    const capture = captures.get(source.url);
    if (!capture || rule.sources.length !== 1 || rule.sources[0]!.url !== source.url) continue;
    let claim: ReturnType<typeof draftRule>;
    try {
      claim = draftRule(candidate, capture.body);
    } catch {
      continue;
    }
    if (claim.deadline !== rule.deadline || rule.releaseLineDeadlines || rule.usageScope) continue;
    if (Object.entries(claim).every(([key, value]) => isDeepStrictEqual(rule[key as keyof RegistryV2Rule], value)))
      return { location: `${source.url}: ${candidate.quote}`, date: !!claim.deadline, authoritative: true };
  }
  return undefined;
}

/** Keep the statements a replay reads, under the digest of the whole response. */
export function compact(url: string, body: string, selection: WebApiSelection): string {
  const text = pageText(body);
  const kept = selection.candidates
    .filter((candidate) => selection.sources[candidate.source]!.url === url)
    .flatMap((candidate) => [
      releaseStatement(candidate, text).statement,
      candidate.quote,
      ...(candidate.successor ? [candidate.successor.quote] : []),
    ]);
  return `# ebb-source sha256=${sha256(body)}\n${[...new Set(kept)].join("\n")}\n`;
}

async function bodiesFrom(context: ImporterContext, selection: WebApiSelection) {
  const bodies = new Map<string, string>();
  for (const { url } of Object.values(selection.sources)) bodies.set(url, await context.fetchText(url));
  return bodies;
}

export function coverageReport(
  selection: WebApiSelection,
  facts: ReturnType<typeof collect>,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const covered = new Set(facts.map(({ candidate }) => candidateKey(candidate)));
  const numerator = baseline.eligibleKeys.filter((key) => covered.has(key)).length;
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator,
      denominator: baseline.eligibleKeys.length,
      growth: numerator - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: facts.map(({ candidate, claim }) => ({
      key: candidateKey(candidate),
      stage: candidate.stage,
      release: candidate.release,
      rule: claim.id,
      source: selection.sources[candidate.source]!.url,
    })),
    unresolved: selection.unresolved,
    skippedScopes: selection.skippedScopes,
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "exact vendor statements in the recorded pages", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

/** The Wayback Machine rate-limits saves, so wait and try again. */
async function archive(url: string) {
  // A pinned page never changes, so an earlier capture is as good as a new one.
  const latest = await liveFinalUrl(`https://web.archive.org/web/2id_/${url}`, 120_000).catch(() => "");
  const timestamp = /\/web\/(\d{14})id_\//u.exec(latest)?.[1];
  if (timestamp) return `https://web.archive.org/web/${timestamp}id_/${url}`;
  for (let attempt = 1; ; attempt++)
    try {
      return await archiveCapture(url);
    } catch (error) {
      if (attempt === 10 || !/HTTP (?:429|5\d\d)/u.test((error as Error).message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 60_000));
    }
}

async function record(selection: WebApiSelection) {
  const live = liveContext();
  const day = isoDate(live.now);
  const bodies = await bodiesFrom(live, selection);
  const facts = collect(selection, bodies);
  const captures = new Map<string, { url: string; sha256: string; at: string; body: string; finalUrl?: string }>();
  for (const source of Object.values(selection.sources)) {
    const body = bodies.get(source.url)!;
    captures.set(source.url, { url: source.url, sha256: sha256(body), at: day, body });
    if (!source.archiveUrl) {
      source.archiveUrl = await archive(source.url);
      // Saved at once, so a rate-limited run resumes without archiving the same page twice.
      await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
    }
    const archived = await live.fetchText(source.archiveUrl);
    captures.set(source.archiveUrl, { url: source.archiveUrl, sha256: sha256(archived), at: day, body: archived });
  }
  selection.capturedAt = day;
  selection.inputs = Object.values(selection.sources).map(({ url }) => ({
    url,
    accessedAt: day,
    sha256: sha256(bodies.get(url)!),
    pointer: "quote",
  }));
  selection.digest = selectionDigest(selection);
  await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  await writeFile(
    RECORDING_PATH,
    `${JSON.stringify(
      {
        schemaVersion: "ebb.importer-recording.v1",
        importer: "web-api-removals",
        recordedAt: day,
        responses: Object.values(selection.sources).map(({ url }) => {
          const body = compact(url, bodies.get(url)!, selection);
          return { url, body, sha256: sha256(body) };
        }),
      },
      null,
      2,
    )}\n`,
  );
  const { readGateEvidence, saveGateEvidence } = await import("../rule-checks/machine/recording.js");
  const evidence = await readGateEvidence(".");
  const kept = evidence.captures.filter(({ url }) => !captures.has(url));
  await saveGateEvidence(".", { ...evidence, captures: [...kept, ...captures.values()] });
  await writeRules(selection, facts, day);
}

/** Add rules and their cases. A recorded rule only changes when the vendor restores the symbol. */
async function writeRules(selection: WebApiSelection, facts: ReturnType<typeof collect>, day: string) {
  const json = async <T>(path: string, fallback: T) =>
    JSON.parse(
      await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return JSON.stringify(fallback);
      }),
    ) as T;
  const shard = await json(SHARD_PATH, {
    schemaVersion: "ebb.registry.v2",
    ecosystem: "infrastructure",
    rules: [] as RegistryV2Rule[],
  });
  const cases = await json(CASES_PATH, { cases: [] as { purl: string; version: string; rules: string[] }[] });
  for (const { candidate, claim } of facts) {
    const existing = shard.rules.find(({ id }) => id === claim.id);
    if (existing) {
      existing.vers = claim.vers;
      continue;
    }
    const source = selection.sources[candidate.source]!;
    shard.rules.push({
      ...claim,
      ...(claim.replacements ? {} : { noSuccessor: { reason: "vendor-names-none" as const, source: source.url } }),
      ...(claim.deadline
        ? {}
        : { noDeadline: { reason: "vendor-gives-no-date" as const, source: source.url, checkedAt: day } }),
      singleSource: {
        reason: "sole-publisher",
        note: `Only ${vendors[candidate.browser]} publishes what ${names[candidate.browser]} ships.`,
      },
      sources: [
        {
          title: source.title,
          url: source.url,
          accessedAt: day,
          archiveUrl: source.archiveUrl!,
          archivedAt: source.archiveUrl!.replace(/^.*\/web\/(\d{4})(\d{2})(\d{2}).*$/u, "$1-$2-$3"),
        },
      ],
      provenance: {
        observedAt: day,
        reviewedAt: day,
        reviewer: "unreviewed",
        method: "imported",
        importer: "web-api-removals",
      },
    });
  }
  const before = (release: string) => `${Number(release.split(".")[0]) - 1}`;
  for (const { purl } of shard.rules) {
    const own = facts.filter(({ claim }) => claim.purl === purl);
    const releases = own.map(({ candidate }) => candidate.release).sort((a, b) => Number(a) - Number(b));
    for (const version of [before(releases[0]!), ...releases]) {
      if (cases.cases.some((item) => item.purl === purl && item.version === version)) continue;
      const rules = own.filter(({ candidate }) => Number(candidate.release) <= Number(version));
      cases.cases.push({ purl, version, rules: rules.map(({ claim }) => claim.id).sort() });
    }
  }
  await writeFile(SHARD_PATH, `${JSON.stringify(shard, null, 2)}\n`);
  await writeFile(CASES_PATH, `${JSON.stringify(cases, null, 2)}\n`);
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" }, check: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<WebApiSelection>(SELECTION_PATH);
  if (values.check) {
    // Pinned pages cannot change, so read the vendors' current Markdown for a correction or restoration.
    const live = liveContext();
    for (const candidate of selection.candidates) {
      const url = selection.sources[candidate.source]!.url.replace(/\/[0-9a-f]{40}\//u, "/main/");
      draftRule(candidate, await live.fetchText(url));
    }
    console.log(`${selection.candidates.length} vendor statements are unchanged.`);
    return;
  }
  if (values.record) await record(selection);
  const recording = await readRecording(RECORDING_PATH);
  const first = collect(selection, await bodiesFrom(replayContext(recording), selection));
  const second = collect(selection, await bodiesFrom(replayContext(recording), selection));
  const report = coverageReport(selection, first, await json(BASELINE_PATH), isDeepStrictEqual(first, second));
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`${first.length} web API facts replayed.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
