/**
 * RubyGems and SwiftPM have no deprecation flag of their own, so the official signal is the archive flag of the
 * repository the package is published from.
 *
 *   node dist/tools/importers/repository-archived.js   read both frozen cohorts live and write their coverage
 */
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { formatPurl, parsePurl } from "../../src/purl.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { liveContext } from "./kit/http.js";
import { noDeadline, noSuccessor } from "./registry-text.js";
import { archiveEvent, GITHUB_API, githubJson, inspectActions } from "./selection/actions-top.js";
import { type DraftRule, fetchJson, type Importer, ImporterError } from "./types.js";

export type PackageType = "gem" | "swift";
export const IMPORTER_IDS = { gem: "rubygems-archived", swift: "swiftpm-archived" } as const;
export const ECOSYSTEMS = { gem: "ruby", swift: "swift" } as const;
export const ALL_VERSIONS = { gem: "vers:gem/*", swift: "vers:semver/*" } as const;
export const selectionPath = (type: PackageType) => `tools/importers/selection/${IMPORTER_IDS[type]}.json`;
export const gemApiUrl = (name: string) => `https://rubygems.org/api/v1/gems/${encodeURIComponent(name)}.json`;
export const repositoryApiUrl = (repository: string) => `${GITHUB_API}/repos/${repository}`;

const githubRepository = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)/iu;
const comparable = (name: string) => name.toLowerCase().replaceAll("_", "-");

/**
 * The repository a gem's own metadata names. A fork often keeps the upstream URL, and a monorepo holds many
 * gems, so the repository must also carry the gem's name before its archive flag counts.
 */
export function gemRepository(
  name: string,
  metadata: { source_code_uri?: unknown; homepage_uri?: unknown },
): { repository: string; pointer: "/source_code_uri" | "/homepage_uri" } | undefined {
  for (const key of ["source_code_uri", "homepage_uri"] as const) {
    const match = typeof metadata[key] === "string" ? githubRepository.exec(metadata[key]) : null;
    if (match && comparable(match[2]!) === comparable(name))
      return { repository: `${match[1]}/${match[2]}`.toLowerCase(), pointer: `/${key}` };
  }
  return undefined;
}

/** `github.com/owner/repo` is the whole identity of a Swift package. */
export function swiftRepository(name: string): string | undefined {
  const match = /^github\.com\/([\w.-]+\/[\w.-]+)$/iu.exec(name);
  return match?.[1]!.toLowerCase();
}

export function repositoryArchivedImporter(type: PackageType, names: readonly string[]): Importer {
  const ecosystem = ECOSYSTEMS[type];
  return {
    id: IMPORTER_IDS[type],
    ecosystem,
    description: `Archived source repositories of ${type === "gem" ? "RubyGems" : "SwiftPM"} packages`,
    sources: [
      ...(type === "gem" ? [{ title: "RubyGems API", url: "https://guides.rubygems.org/rubygems-org-api/" }] : []),
      { title: "GitHub repository API", url: "https://docs.github.com/rest/repos/repos#get-a-repository" },
    ],
    async import(context) {
      const notes: string[] = [];
      const packages = new Map<string, string>();
      for (const name of [...new Set(names)].sort()) {
        let repository: string | undefined;
        if (type === "swift") repository = swiftRepository(name);
        else {
          try {
            repository = gemRepository(name, await fetchJson(context, gemApiUrl(name)))?.repository;
          } catch (error) {
            if (!(error instanceof ImporterError && error.message.endsWith("HTTP 404"))) throw error;
          }
        }
        if (repository) packages.set(name, repository);
        else notes.push(`${name}: no GitHub repository of its own is declared.`);
      }

      const repositories = await inspectActions(context, [...new Set(packages.values())].sort(), "archived");
      const rules: DraftRule[] = [];
      for (const [name, repository] of packages) {
        if (!repositories.get(repository)?.isArchived) continue;
        const apiUrl = repositoryApiUrl(repository);
        const metadata = await fetchJson<{ full_name?: unknown; archived?: unknown }>(context, apiUrl, githubJson);
        if (typeof metadata.full_name !== "string" || metadata.full_name.toLowerCase() !== repository)
          throw new ImporterError(`GitHub returned a different repository for ${repository}.`);
        if (metadata.archived !== true) continue;
        const slash = name.lastIndexOf("/");
        const purl = formatPurl({
          type,
          name: name.slice(slash + 1),
          ...(slash >= 0 && { namespace: name.slice(0, slash) }),
        });
        const label = type === "gem" ? name : repository;
        rules.push({
          id: `${ecosystem}.${type === "gem" ? "gem" : "package"}.${label.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}.repository-archived`,
          ecosystem,
          purl,
          vers: ALL_VERSIONS[type],
          event: archiveEvent,
          title: `${parsePurl(purl).name} has an archived source repository`,
          summary: `The owner archived ${repository}, the repository ${label} is published from. The archive flag does not give a retirement date.`,
          severity: "medium",
          confidence: "likely",
          confidenceNote: "GitHub's archive flag identifies the owner action but gives no effective retirement date.",
          noDeadline: noDeadline(apiUrl, context.now),
          noSuccessor: noSuccessor(apiUrl),
          sources: [
            { title: `GitHub archived flag: ${repository}`, url: apiUrl },
            ...(type === "gem" ? [{ title: `RubyGems metadata: ${name}`, url: gemApiUrl(name) }] : []),
          ].map((source) => ({ ...source, accessedAt: isoDate(context.now) })),
        });
      }
      return { rules, notes };
    },
  };
}

export interface Selection {
  schemaVersion: "ebb.repository-archived.selection.v1";
  selectionQuery: string;
  packages: string[];
}

export const readSelection = async (type: PackageType) =>
  JSON.parse(await readFile(selectionPath(type), "utf8")) as Selection;

export function coverageReport(
  type: PackageType,
  selection: Selection,
  output: Awaited<ReturnType<Importer["import"]>>,
  now: Date,
) {
  return metric({
    date: isoDate(now),
    selection: { path: selectionPath(type), query: selection.selectionQuery },
    coverage: { numerator: output.rules.length, denominator: selection.packages.length },
    verified: output.rules.map(({ id, purl }) => ({ id, purl })),
    unresolved: {
      noRepository: output.notes.length,
      notArchived: selection.packages.length - output.notes.length - output.rules.length,
    },
    freshness: { accessedAt: isoDate(now), maxAgeDays: 30 },
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const live = liveContext(new Date(), 30_000, process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN);
  for (const type of ["gem", "swift"] as const) {
    const selection = await readSelection(type);
    const output = await repositoryArchivedImporter(type, selection.packages).import(live);
    const path = `metrics/coverage/${IMPORTER_IDS[type]}.json`;
    await writeFile(path, `${JSON.stringify(coverageReport(type, selection, output, live.now), null, 2)}\n`);
    console.log(path, output.rules.map(({ id }) => id).join(" "));
  }
}
