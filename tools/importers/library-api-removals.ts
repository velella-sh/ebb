/**
 * Draft `removed` rules for library APIs from the statements frozen in the selection file.
 * Adding a library: see docs/library-api-removals.md.
 *
 *   node dist/tools/importers/library-api-removals.js   read the pinned sources and add missing rules
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { UsageMatcher } from "../../src/domain.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { isoDate } from "./canonical.js";
import { liveContext } from "./kit/http.js";
import { ImporterError } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/library-api-removals.json";

interface Statement {
  module: string;
  symbol: string;
  shape: "call" | "reference";
  quote: string;
  /** A successor the project names, quoted from the release's replacement source. */
  replacement?: { text: string; quote: string; purl?: string };
}

interface Release {
  id: string;
  ecosystem: "npm" | "python";
  purl: string;
  vers: string;
  title: string;
  project: string;
  version: string;
  source: string;
  replacementSource?: string;
  /** The line that carries the release day. */
  dateStatement: string;
  symbols: Statement[];
}

export interface LibrarySelection {
  schemaVersion: "ebb.library-api-removals.selection.v1";
  sources: Record<string, { title: string; url: string; date: string }>;
  releases: Release[];
}

const flat = (text: string) => text.replace(/\s+/gu, " ");
const leaf = (name: string) => name.split(".").at(-1)!;

/** One rule for one release, or a refusal. */
export function draftRule(selection: LibrarySelection, release: Release, bodies: ReadonlyMap<string, string>) {
  const read = (key: string) => {
    const body = bodies.get(selection.sources[key]!.url);
    if (body === undefined) throw new ImporterError(`Missing response for ${key}.`);
    return flat(body);
  };
  const text = read(release.source);
  const need = (haystack: string, quote: string, name: string) => {
    if (!haystack.includes(flat(quote)) || !quote.includes(leaf(name)))
      throw new ImporterError(`Missing statement about ${name} for ${release.id}.`);
  };
  const series = release.version.split(".").slice(0, 2).join(".");
  const written = /[A-Z][a-z]+ \d{1,2}, \d{4}/u.exec(release.dateStatement)?.[0];
  if (!written || !text.includes(flat(release.dateStatement)) || !text.includes(series))
    throw new ImporterError(`The source does not date ${release.project} ${release.version}.`);
  const usage: UsageMatcher[] = [];
  const names: string[] = [];
  const replacements = new Map<string, NonNullable<RegistryV2Rule["replacements"]>[number]>();
  for (const { module, symbol, shape, quote, replacement } of release.symbols) {
    need(text, quote, symbol);
    if (!/remov/iu.test(quote)) throw new ImporterError(`The statement does not remove ${module}.${symbol}.`);
    if (replacement) {
      need(
        `${text} ${read(release.replacementSource ?? release.source)}`,
        replacement.quote,
        leaf(replacement.text.split(" ")[0]!),
      );
      // A successor in the same package names its range, so it is not read as the removed versions of itself.
      replacements.set(replacement.text, {
        purl: replacement.purl ?? release.purl,
        name: replacement.text,
        kind: "successor",
        ...(replacement.purl ? {} : { vers: release.vers }),
      });
    }
    names.push(`${module}.${symbol}`);
    for (const language of release.ecosystem === "npm" ? (["javascript", "typescript"] as const) : ["python" as const])
      usage.push({
        kind: "symbol",
        language,
        module,
        symbol,
        shape,
        ...(replacement ? { replacement: replacement.text } : {}),
      });
  }
  return {
    id: release.id,
    ecosystem: release.ecosystem,
    purl: release.purl,
    vers: release.vers,
    event: "removed" as const,
    title: release.title,
    summary: `${release.project} ${release.version} removes ${names.join(", ")}.`,
    severity: "high" as const,
    ...(replacements.size ? { replacements: [...replacements.values()] } : {}),
    deadline: isoDate(new Date(`${written} UTC`)),
    usageScope: "source" as const,
    usage,
  };
}

let pinned: LibrarySelection | undefined;
/** The evidence gate: a rule passes only when its cited captures still carry the frozen statements. */
export function libraryApiClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, { body: string }>) {
  if (rule.usageScope !== "source") return;
  pinned ??= JSON.parse(
    readFileSync(new URL(`../../../${SELECTION_PATH}`, import.meta.url), "utf8"),
  ) as LibrarySelection;
  const release = pinned.releases.find(({ id }) => id === rule.id);
  if (!release) return;
  const bodies = new Map([...captures].map(([url, { body }]) => [url, body]));
  let claim: ReturnType<typeof draftRule>;
  try {
    claim = draftRule(pinned, release, bodies);
  } catch {
    return;
  }
  const url = pinned.sources[release.source]!.url;
  if (!rule.sources.some((source) => source.url === url) || rule.releaseLineDeadlines) return;
  if (!Object.entries(claim).every(([key, value]) => isDeepStrictEqual(rule[key as keyof RegistryV2Rule], value)))
    return;
  if (!claim.replacements && rule.replacements) return;
  return {
    location: `${url}: ${[...new Set(release.symbols.map(({ quote }) => quote))].join(" ")}`,
    date: true,
    authoritative: true,
  };
}

const json = async <T>(path: string, fallback?: T): Promise<T> =>
  JSON.parse(
    await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT" || fallback === undefined) throw error;
      return JSON.stringify(fallback);
    }),
  ) as T;
const save = (path: string, value: unknown) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`);

/** Read the pinned sources, keep them as gate evidence and add the rules and cases that are missing. */
async function main() {
  const selection = await json<LibrarySelection>(SELECTION_PATH);
  const live = liveContext();
  const day = isoDate(live.now);
  const bodies = new Map<string, string>();
  for (const { url } of Object.values(selection.sources)) bodies.set(url, await live.fetchText(url));
  const drafts = selection.releases.map((release) => ({ release, claim: draftRule(selection, release, bodies) }));

  const { readGateEvidence, saveGateEvidence } = await import("../rule-checks/machine/recording.js");
  const evidence = await readGateEvidence(".");
  const known = new Set(evidence.captures.map(({ url }) => url));
  for (const [url, body] of bodies)
    if (!known.has(url))
      evidence.captures.push({ url, sha256: createHash("sha256").update(body).digest("hex"), at: day, body });
  await saveGateEvidence(".", evidence);

  for (const ecosystem of ["npm", "python"] as const) {
    const own = drafts.filter(({ release }) => release.ecosystem === ecosystem);
    const path = `registry/shards/${ecosystem}/${ecosystem === "npm" ? "06" : "04"}-library-apis.json`;
    // A new part repeats the header of the first one, without its observations.
    const first = `registry/shards/${ecosystem}/${ecosystem === "npm" ? "01-packages" : "01-runtime-and-packages"}.json`;
    const { rules: _rules, unmaintained: _unmaintained, ...header } = await json<RegistryV2>(first);
    const shard = await json(path, { ...header, rules: [] as object[] });
    for (const { release, claim } of own) {
      if ((shard.rules as { id: string }[]).some(({ id }) => id === claim.id)) continue;
      const main = selection.sources[release.source]!;
      const cited = [...new Set([release.source, release.replacementSource ?? release.source])];
      shard.rules.push({
        ...claim,
        ...(claim.replacements ? {} : { noSuccessor: { reason: "vendor-names-none", source: main.url } }),
        ...(cited.length === 1
          ? {
              singleSource: {
                reason: "sole-publisher",
                note: `Only the ${release.project} project publishes its removals.`,
              },
            }
          : {}),
        sources: cited.map((key) => {
          const { title, url, date } = selection.sources[key]!;
          return { title, url, accessedAt: day, archiveUrl: url, archivedAt: date };
        }),
        provenance: {
          observedAt: day,
          reviewedAt: day,
          reviewer: "unreviewed",
          method: "imported",
          importer: "library-api-removals",
        },
      });
    }
    await save(path, shard);

    const casesPath = `cases/${ecosystem}.json`;
    const file = await json<{ cases: { purl: string; version: string; rules: string[]; scope?: string }[] }>(casesPath);
    const { cases } = file;
    const major = (version: string) => Number.parseFloat(version);
    for (const purl of new Set(own.map(({ release }) => release.purl))) {
      const releases = own.filter(({ release }) => release.purl === purl).map(({ release }) => release);
      const first = Math.min(...releases.map(({ version }) => major(version)));
      for (const version of [`${Math.floor(first) - 1}.0.0`, ...releases.map((release) => release.version)]) {
        if (cases.some((item) => item.purl === purl && item.version === version && item.scope === "source")) continue;
        const rules = releases.filter((release) => major(release.version) <= major(version)).map(({ id }) => id);
        cases.push({ purl, version, rules: rules.sort(), scope: "source" });
      }
    }
    await save(casesPath, file);
  }
  console.log(`${drafts.length} library API releases read.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
