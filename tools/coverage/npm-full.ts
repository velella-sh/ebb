import { metric } from "../metrics/header.js";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { purlIdentity } from "../../src/purl.js";
import type { RegistryV2 } from "../../src/registry.js";
import { purlFor } from "../importers/npm.js";
import { NPM_WEEKLY_CAP } from "../importers/npm-cache.js";
import { deprecatedMajorRanges, NPM_DOWNLOAD_FLOOR, npmMessage, readPackument } from "../importers/npm-versions.js";
import { NPM_LIMIT, NPM_SELECTION, type NpmSelection } from "../importers/selection/npm-top.js";
import { ImporterError, type DraftRegistry } from "../importers/types.js";
import { npmDeprecationCoverage } from "./npm-deprecated.js";
import { readPublic } from "./top-flags.js";
import { coversPackage } from "./top-packages.js";

export const NPM_FULL_COVERAGE = "metrics/coverage/npm-full.json";
const depths = [10_000, 25_000, 50_000, 100_000] as const;
const sampleSize = 64;
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

interface SurveyRanking {
  sources: string[];
  packages: { name: string; weeklyDownloads: number }[];
}

interface Sample {
  name: string;
  rank: number;
  latest?: string;
  latestDeprecated?: boolean;
  allVersionsDeprecated?: boolean;
  ranges?: { version: string; vers: string }[];
}

export interface NpmPackedCheck {
  id: string;
  purl: string;
  kind: "direct" | "dependency";
  version: string;
  negative: string;
}

export function sampleBand(packages: SurveyRanking["packages"], start: number, end: number) {
  return packages
    .slice(start, end)
    .map(({ name }, index) => ({ name, rank: start + index + 1, order: digest(`npm-full-1864:${name}`) }))
    .sort((a, b) => a.order.localeCompare(b.order))
    .slice(0, sampleSize)
    .map(({ name, rank }) => ({ name, rank }));
}

async function sample(ranking: SurveyRanking, selection: NpmSelection) {
  const bands = [];
  let previous: number = 5_000;
  for (const depth of depths) {
    // The chosen depth uses its pinned download window. The larger discovery
    // ranking is exploratory and has npm search's rolling weekly counts.
    const pool = depth === NPM_LIMIT ? selection.packages : ranking.packages;
    const sampled: Sample[] = [];
    if (pool.length >= depth) {
      for (const { name, rank } of sampleBand(pool, previous, depth)) {
        const document = await readPackument(
          {
            now: new Date(),
            async fetchText(url, options) {
              await delay(125);
              const response = await readPublic(url, options?.accept, true);
              if (response.status === 404) throw new ImporterError(`GET ${url} failed: HTTP 404`);
              return response.body;
            },
          },
          name,
        );
        const latest = document?.["dist-tags"]?.latest;
        if (!document || !latest) {
          sampled.push({ name, rank });
          continue;
        }
        const entries = Object.values(document.versions ?? {});
        const latestDeprecated = !!npmMessage(document.versions?.[latest]);
        sampled.push({
          name,
          rank,
          latest,
          latestDeprecated,
          allVersionsDeprecated: entries.length > 0 && entries.every((entry) => !!npmMessage(entry)),
          ranges: latestDeprecated
            ? []
            : deprecatedMajorRanges(document).map(({ vers, version }) => ({ vers, version })),
        });
      }
    }
    const observed = sampled.filter(({ latest }) => latest !== undefined);
    const latestDeprecated = observed.filter((entry) => entry.latestDeprecated).length;
    const versionLineDrafts = observed.reduce((total, entry) => total + (entry.ranges?.length ?? 0), 0);
    bands.push({
      depth,
      firstRank: previous + 1,
      source: depth === NPM_LIMIT ? "pinned-downloads" : "npm-search",
      rankingNames: pool.length,
      depthDownloads: pool[depth - 1]?.weeklyDownloads ?? null,
      sampleSize: sampled.length,
      observed: observed.length,
      latestDeprecated,
      wholePackage: observed.filter((entry) => entry.allVersionsDeprecated).length,
      versionLineDrafts,
      estimatedDraftsInBand: observed.length
        ? Math.round(((depth - previous) * (latestDeprecated + versionLineDrafts)) / observed.length)
        : null,
      coldPackumentRequests: depth,
      rotatingPackumentRequestsPerWeek: Math.ceil(depth / 12),
      sampled,
    });
    previous = depth;
  }
  return {
    observedAt: new Date().toISOString().slice(0, 10),
    chosenDepth: NPM_LIMIT,
    dependencyDownloadFloor: NPM_DOWNLOAD_FLOOR,
    weeklyRequestCap: NPM_WEEKLY_CAP,
    estimatedWeekModel:
      "One cold packument per ranked candidate, plus closure and successor lookups. A warm week adds changed packages and replica requests to the rotation estimate.",
    selectionRationale:
      "10,000 is the largest tested depth whose cold packument fetch alone fits the weekly cap. Dependency expansion uses a separate 100,000 weekly download floor.",

    discoverySources: ranking.sources,
    bands,
  };
}

export function npmRegistryCoverage(selection: NpmSelection, registry: RegistryV2) {
  const selected = new Set(selection.packages.map(({ name }) => purlFor(name)));
  const rules = registry.rules.filter(({ event, usage }) => event === "deprecated" && !usage?.length);
  const direct = new Set(rules.map(({ purl }) => purlIdentity(purl)).filter((purl) => selected.has(purl)));
  return {
    selected: selected.size,
    registryDeprecatedRules: rules.length,
    selectedPackagesWithRule: direct.size,
    selectedShareWithRule: direct.size / selected.size,
  };
}

async function main(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      survey: { type: "string" },
      out: { type: "string" },
      latest: { type: "string" },
      versions: { type: "string" },
    },
  });
  const read = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const [selection, registry] = await Promise.all([
    read<NpmSelection>(NPM_SELECTION),
    read<RegistryV2>("registry/npm.json"),
  ]);
  if (!!values.latest !== !!values.versions)
    throw new Error("Provide both npm draft files to calculate weekly coverage.");
  const output = {
    ...(values.survey
      ? { survey: await sample(await read<SurveyRanking>(values.survey), selection) }
      : await read<Record<string, unknown>>(NPM_FULL_COVERAGE)),
    registry: npmRegistryCoverage(selection, registry),
    ...(values.latest &&
      values.versions && {
        weekly: await Promise.all([read<DraftRegistry>(values.latest), read<DraftRegistry>(values.versions)]).then(
          ([latest, versions]) => ({
            ...npmDeprecationCoverage(selection, latest, versions, registry.rules),
            dependencyParents: { ...latest.dependencyParents, ...versions.dependencyParents },
            drafts: [...latest.rules, ...versions.rules].map((rule) => ({
              id: rule.id,
              outcome: coversPackage(
                registry.rules.filter(({ event, usage }) => event === "deprecated" && !usage?.length),
                purlIdentity(rule.purl),
                String(rule["x-npm"]?.latest ?? (rule["x-npm"]?.versions as string[] | undefined)?.at(-1)),
              )
                ? "covered"
                : "awaiting-promotion",
            })),
          }),
        ),
      }),
  };
  const formatted = `${JSON.stringify(metric(output), null, 2)}\n`;
  if (values.out) await writeFile(values.out, formatted);
  else process.stdout.write(formatted);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
