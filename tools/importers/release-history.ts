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

const run = promisify(execFile);
const stable = /^(\d+(?:\.\d+){0,3})(?:\.(?:Final|RELEASE))?$/u;

type Capture = {
  file: string;
  pattern?: string;
  reference?: string;
  kind?: "npm" | "dotnet" | "node" | "rubygems" | "git-tree";
} & ({ url: string; git?: never } | { git: string; url?: never });

interface ProductSource {
  captures: Capture[];
  majorFrom?: number;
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
  return { mapped, total: products.length };
}

export function buildHistoryLines(versions: readonly string[], majorFrom?: number): ReleaseHistoryLine[] {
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
    const id = majorFrom !== undefined && major >= majorFrom ? `${major}.x` : `${major}.${minor}`;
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
  const { mapped, total } = mapCoveredProducts(catalog, aliases, componentRules);
  const sources = (await json("tools/importers/release-history-sources.json")) as Record<string, ProductSource>;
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
    const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.text();
  };
  const products = [];
  const inventory = [];
  for (const [id, purls] of mapped) {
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
    const versions = verified
      .flatMap(({ versions }) => versions)
      .filter((version) => !config.exclude?.includes(version));
    const lines = buildHistoryLines(versions, config.majorFrom);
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
  const baseline = (await run("git", ["rev-parse", "HEAD"])).stdout.trim();
  const report = {
    schemaVersion: "ebb.release-history-coverage.v1",
    measuredAt: date,
    commit: baseline,
    catalog: { accessedAt: catalog.checkedAt, total, mapped: products.length },
    items: inventory,
  };
  const output = { schemaVersion: "ebb.release-history.v1", products };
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
