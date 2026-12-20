import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";

import { supportedVersions } from "../../src/pick-version.js";
import { PurlError, purlIdentity } from "../../src/purl.js";
import type { ProductReleaseHistory, ReleaseHistoryLine } from "../../src/release-history.js";
import { defaultRuleFiles } from "../../src/rule-lint.js";
import { isComponentRule, isIsoDate, type RegistryV2Rule, validateRegistryV2 } from "../../src/registry.js";
import { readProducts, type AliasEntry } from "../purl/purl-aliases-endoflife.js";
import { liveContext } from "./kit/http.js";

const run = promisify(execFile);
const stable = /^(\d+(?:\.\d+){0,3})(?:\.(?:Final|RELEASE))?$/u;

type Capture = {
  file: string;
  pattern?: string;
  reference?: string;
  kind?: "npm" | "dotnet" | "node" | "rubygems" | "git-tree" | "julia" | "zig" | "unity";
} & ({ url: string; git?: never } | { git: string; url?: never });

interface ProductSource {
  captures: Capture[];
  majorFrom?: number;
  channelFormat?: "year-month";
  purls?: readonly string[];
  include?: string;
  exclude?: readonly string[];
  gap?: string;
  versionCommand?: { command: string; url: string };
}

const extraIdentities: Record<string, readonly string[]> = {
  dotnet: ["pkg:generic/dotnet"],
  go: ["pkg:generic/golang"],
  kubernetes: ["pkg:generic/kubernetes"],
  mariadb: ["pkg:generic/mariadb"],
  mongodb: ["pkg:generic/mongodb"],
  nodejs: ["pkg:github/nodejs/node", "pkg:generic/nodejs"],
  python: ["pkg:generic/python"],
  redis: ["pkg:generic/redis"],
  ruby: ["pkg:generic/ruby"],
};

function publishedIdentity(purl: string): string | undefined {
  try {
    return purlIdentity(purl);
  } catch (error) {
    if (error instanceof PurlError) return undefined;
    throw error;
  }
}

export function mapCoveredProducts(
  catalog: unknown,
  aliases: readonly AliasEntry[],
  rules: readonly Pick<RegistryV2Rule, "purl">[],
  sources: Readonly<Record<string, ProductSource>> = {},
) {
  const identities = new Set(rules.map(({ purl }) => purlIdentity(purl)));
  const mapped = new Map<string, string[]>();
  const products = readProducts(catalog);
  for (const { name, identifiers } of products) {
    const purls = identifiers.filter(({ type }) => type === "purl").map(({ id }) => id);
    for (const { purl, canonical, endoflife } of aliases) {
      if (endoflife !== name) continue;
      purls.push(purl);
      if (canonical) purls.push(canonical);
    }
    purls.push(...(extraIdentities[name] ?? []));
    const covered = [...new Set(purls.map(publishedIdentity))]
      .filter((id): id is string => id !== undefined && identities.has(id))
      .sort();
    if (covered.length > 0) mapped.set(name, covered);
  }
  // Explicitly reviewed package identities also allow publication history for products with no rules.
  // The source configuration records vendor identities when the catalog has no matching PURL.
  for (const [id, { purls }] of Object.entries(sources)) {
    if (!purls?.length) continue;
    mapped.set(id, [...new Set([...purls.map(purlIdentity), ...(mapped.get(id) ?? [])])].sort());
  }
  return { mapped: new Map([...mapped].sort(([a], [b]) => a.localeCompare(b))), total: products.length };
}

export function buildHistoryLines(
  versions: readonly string[],
  majorFrom?: number,
  channelFormat?: ProductSource["channelFormat"],
): ReleaseHistoryLine[] {
  const lines = new Map<string, { first: string; latest: string }>();
  const ordered = [...new Set(versions)]
    .flatMap((version) => {
      const core = stable.exec(version)?.[1];
      return core ? [{ version, parts: core.split(".").map(Number) }] : [];
    })
    .sort((a, b) => {
      const left = a.parts;
      const right = b.parts;
      for (let index = 0; index < 4; index++) {
        const byPart = (left[index] ?? 0) - (right[index] ?? 0);
        if (byPart !== 0) return byPart;
      }
      return left.length - right.length || a.version.length - b.version.length;
    });
  for (const {
    version,
    parts: [major = 0, minor = 0],
  } of ordered) {
    const minorLabel = channelFormat === "year-month" ? String(minor).padStart(2, "0") : String(minor);
    const id = majorFrom !== undefined && major >= majorFrom ? `${major}.x` : `${major}.${minorLabel}`;
    const present = lines.get(id);
    if (present) present.latest = version;
    else lines.set(id, { first: version, latest: version });
  }
  return [...lines].map(([id, bounds]) => ({ id, ...bounds }));
}

type ReadSource = (file: string, url?: string, git?: string) => Promise<string>;

async function capturedVersions(capture: Capture, asOf: string, read: ReadSource): Promise<string[]> {
  const raw = await read(capture.file, capture.url, capture.git);
  const knownBy = (date: string | undefined) =>
    date !== undefined && isIsoDate(date.slice(0, 10)) && date.slice(0, 10) <= asOf;
  if (capture.kind === "npm") {
    const meta = JSON.parse(raw) as { versions: Record<string, unknown>; time: Record<string, string> };
    return Object.keys(meta.versions).filter((version) => knownBy(meta.time[version]));
  }
  if (capture.kind === "node") {
    const releases = JSON.parse(raw) as { version: string; date: string }[];
    return releases.filter(({ date }) => knownBy(date)).map(({ version }) => version.replace(/^v/u, ""));
  }
  if (capture.kind === "rubygems") {
    const releases = JSON.parse(raw) as { number: string; platform: string; created_at: string }[];
    return releases
      .filter((release) => release.platform === "ruby" && knownBy(release.created_at))
      .map(({ number }) => number);
  }
  if (capture.kind === "unity") {
    type Page = { total: number; limit: number; offset: number; results: { version: string; releaseDate: string }[] };
    const first = JSON.parse(raw) as Page;
    if (!Number.isInteger(first.limit) || first.limit <= 0 || first.offset !== 0 || !capture.url) {
      throw new Error(`Invalid Unity archive pagination for ${capture.file}.`);
    }
    const pages = [first];
    const url = new URL(capture.url);
    for (let offset = first.limit; offset < first.total; offset += first.limit) {
      url.searchParams.set("offset", String(offset));
      const page = JSON.parse(await read(`${capture.file}-${offset}`, url.href)) as Page;
      if (page.offset !== offset || page.total !== first.total || !page.results.length) {
        throw new Error(`Unity archive changed during collection for ${capture.file}.`);
      }
      pages.push(page);
    }
    return pages.flatMap(({ results }) =>
      results.flatMap(({ version, releaseDate }) =>
        knownBy(releaseDate) ? (/^([0-9]+\.[0-9]+\.[0-9]+)f[0-9]+$/u.exec(version)?.[1] ?? []) : [],
      ),
    );
  }
  if (capture.kind === "julia" || capture.kind === "zig") {
    const releases = JSON.parse(raw) as Record<string, { stable?: boolean; date?: string }>;
    return Object.entries(releases).flatMap(([version, release]) =>
      (capture.kind === "julia" ? release.stable === true : knownBy(release.date)) ? [version] : [],
    );
  }
  if (capture.kind === "dotnet") {
    const index = JSON.parse(raw) as { "releases-index": { "channel-version": string; "releases.json": string }[] };
    const channels = await Promise.all(
      index["releases-index"].map(async (channel) => {
        const data = await read(`dotnet-${channel["channel-version"]}.raw`, channel["releases.json"]);
        const releases = JSON.parse(data) as { releases: { "release-date": string; runtime?: { version: string } }[] };
        return releases.releases.flatMap((release) =>
          release.runtime && knownBy(release["release-date"]) ? [release.runtime.version] : [],
        );
      }),
    );
    return channels.flat();
  }
  if (!capture.pattern) throw new Error(`Missing release pattern for ${capture.file}.`);
  const pattern = new RegExp(capture.pattern, "gmu");
  const text = capture.git
    ? raw
        .split("\n")
        .map((line) => line.split("\trefs/tags/")[1] ?? "")
        .join("\n")
    : capture.kind === "git-tree"
      ? gitTreePaths(raw)
      : raw;
  return [...text.matchAll(pattern)].flatMap((match) => match[1]?.replaceAll("_", ".") ?? []);
}

function gitTreePaths(raw: string): string {
  const tree = JSON.parse(raw) as { truncated?: boolean; tree: { path: string }[] };
  if (tree.truncated) throw new Error("The publisher's release tree is truncated.");
  return tree.tree.map(({ path }) => path).join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      captures: { type: "string" },
      product: { type: "string", multiple: true },
      date: { type: "string", default: new Date().toISOString().slice(0, 10) },
      write: { type: "boolean" },
    },
  });
  const date = values.date;
  if (!isIsoDate(date)) throw new Error("--date must be a UTC calendar day.");
  const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));
  const catalog = await json("tools/coverage/endoflife-products.json");
  const { aliases } = (await json("registry/aliases.json")) as { aliases: AliasEntry[] };
  const rules = (
    await Promise.all(
      (await defaultRuleFiles()).map(async (file) => validateRegistryV2(await readFile(file, "utf8")).rules),
    )
  ).flat();
  const componentRules = rules.filter(isComponentRule);
  const sources = (await json("tools/importers/release-history-sources.json")) as Record<string, ProductSource>;
  const { mapped, total } = mapCoveredProducts(catalog, aliases, componentRules, sources);
  const selected = new Set(values.product ?? mapped.keys());
  for (const id of selected) {
    if (!mapped.has(id)) throw new Error(`Unknown publication history product ${id}.`);
  }
  const context = liveContext(new Date(date + "T00:00:00Z"), 45_000);
  const read: ReadSource = async (file, url, git) => {
    if (values.captures) return readFile(join(values.captures, file), "utf8");
    if (git) {
      const { stdout } = await run("git", ["ls-remote", "--tags", "--refs", `https://github.com/${git}.git`], {
        timeout: 45_000,
        maxBuffer: 8 * 1024 * 1024,
      });
      return stdout;
    }
    if (!url || new URL(url).protocol !== "https:") throw new Error(`Invalid source URL for ${file}.`);
    return context.fetchText(url);
  };
  const products = [];
  const inventory = [];
  for (const [id, purls] of mapped) {
    if (!selected.has(id)) continue;
    const config = sources[id];
    if (!config) throw new Error(`Review a publication archive for newly mapped product ${id}.`);
    const captured = await Promise.all(
      config.captures.map(async (capture) => ({
        url: capture.reference ?? capture.url ?? `https://github.com/${capture.git}/tags`,
        versions: await capturedVersions(capture, date, read),
      })),
    );
    const verified = captured.filter(({ versions }) => versions.some((version) => stable.test(version)));
    const [primary, ...archives] = verified;
    if (!primary) throw new Error(`No stable releases found for ${id}.`);
    const include = config.include && new RegExp(config.include, "u");
    const versions = verified
      .flatMap(({ versions }) => versions)
      .filter((version) => (!include || include.test(version)) && !config.exclude?.includes(version));
    const lines = buildHistoryLines(versions, config.majorFrom, config.channelFormat);
    if (lines.length === 0) throw new Error(`No reviewed release lines found for ${id}.`);
    const product: ProductReleaseHistory = {
      history: {
        source: { url: primary.url, accessedAt: date },
        ...(archives.length ? { archives: archives.map(({ url }) => ({ url, accessedAt: date })) } : {}),
        lines,
        ...(config.gap ? { gap: config.gap } : {}),
      },
      ...(config.versionCommand
        ? {
            versionCommand: config.versionCommand.command,
            versionCommandSource: { url: config.versionCommand.url, accessedAt: date },
          }
        : {}),
    };
    products.push({ id, purls, ...product });
    const recorded = new Set(lines.map(({ id }) => id));
    inventory.push({
      id,
      purls,
      first: lines[0]?.first,
      lines: lines.length,
      ...(config.gap ? { gap: config.gap } : {}),
      byPurl: purls.map((purl) => {
        const ruleLines = supportedVersions(purl, { asOf: date, rules: componentRules })
          .lines.map(({ id }) => id)
          .filter((id) => id !== "*");
        return {
          purl,
          ruleLines: ruleLines.length,
          publicationOnly: lines.filter(({ id }) => !ruleLines.includes(id)).length,
          ruleOnly: ruleLines.filter((id) => !recorded.has(id)),
        };
      }),
    });
  }
  let published = products;
  let reported = inventory;
  if (values.product) {
    const current = (await json("registry/tables/release-history.json")) as { products: typeof products };
    const coverage = (await json("metrics/coverage/release-history.json")) as { items: typeof inventory };
    const replace = <T extends { id: string }>(existing: T[], updates: T[]) => [
      ...new Map(existing.concat(updates).map((row) => [row.id, row] as const)).values(),
    ];
    published = replace(current.products, products);
    reported = replace(coverage.items, inventory);
  }
  const baseline = (await run("git", ["rev-parse", "HEAD"])).stdout.trim();
  const report = {
    schemaVersion: "ebb.release-history-coverage.v1",
    measuredAt: date,
    commit: baseline,
    catalog: {
      accessedAt: catalog.checkedAt,
      total,
      mapped: published.filter(({ id }) => catalog.result.some((product: { name: string }) => product.name === id))
        .length,
    },
    items: reported,
  };
  const output = { schemaVersion: "ebb.release-history.v1", products: published };
  const serialize = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  if (values.write) {
    await writeFile("registry/tables/release-history.json", serialize(output));
    await writeFile("metrics/coverage/release-history.json", serialize(report));
  } else console.log(serialize({ output, report }).trimEnd());
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
