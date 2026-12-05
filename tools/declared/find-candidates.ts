import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { readPublic } from "../coverage/top-flags.js";
import type { PackageRegistry } from "../coverage/top-lists.js";
import { ruledPackages } from "../importers/declared-candidates.js";
import { registryUrl } from "../importers/npm.js";
import { supportTable } from "./draft.js";

export interface PackageInput {
  registry: PackageRegistry;
  package: string;
  weeklyDownloads: number;
  downloadsSource: string;
}

export interface ResolvedPackage extends PackageInput {
  repository: string;
  registrySource: string;
}

export interface PolicyFile {
  path: string;
  markdown: string;
}

export interface RepositoryObservation {
  name: string;
  id: number;
  commit: string;
  archived: boolean;
  fork: boolean;
  files: PolicyFile[];
  contributionGuide?: string;
  outsidePullRequest?: string;
}

function repository(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const match =
    /^(?:(?:git\+)?https:\/\/github\.com\/|(?:git\+)?ssh:\/\/git@github\.com\/|git@github\.com:|github:)([a-z\d][a-z\d.-]*\/[a-z\d][a-z\d_.-]*)(?:[\/#?]|$)/iu.exec(
      value,
    );
  return match?.[1]?.replace(/\.git$/iu, "");
}

export function repositoryFromMetadata(registry: PackageRegistry, metadata: unknown): string | undefined {
  if (!metadata || typeof metadata !== "object") return undefined;
  const object = metadata as {
    repository?: string | { url?: string };
    info?: { project_urls?: Record<string, string>; home_page?: string };
  };
  if (registry === "npm") {
    return repository(typeof object.repository === "string" ? object.repository : object.repository?.url);
  }
  const sources = Object.entries(object.info?.project_urls ?? {})
    .filter(([name]) => /^(?:source(?: code| repository)?|code|github|repository|repo)$/iu.test(name.trim()))
    .map(([, value]) => value);
  return [...sources, object.info?.home_page].map(repository).find(Boolean);
}

const version = /(?:[<>=~^]\s*)?v?\d+(?:\.(?:\d+|[x*])){1,2}|\bv\d+\b/iu;

export function detectSupport(markdown: string): "table" | "list" | undefined {
  // GitHub's unchanged SECURITY.md template names example versions, so it cannot establish a policy.
  if (
    /Use this section to tell people about which versions|Use this section to tell people how to report/iu.test(
      markdown,
    )
  ) {
    return undefined;
  }
  const table = supportTable(markdown);
  if (table?.rows.some((row) => row.some((cell) => version.test(cell) || /^(?:latest|<\s*latest)$/iu.test(cell))))
    return "table";

  let inSupportSection = false;
  for (const raw of markdown.split(/\r?\n/u)) {
    const line = raw.trim();
    if (line.startsWith("#")) {
      inSupportSection =
        /^#+\s+(?:supported (?:release lines|versions)|version support|security support|support policy)\b/iu.test(line);
    }
    const bullet = /^(?:[-*+] |\d+\. )/u.test(line);
    if (
      bullet &&
      version.test(line) &&
      /\b(?:supported|unsupported|end.of.life|end.of.support|eol|maintenance|security fixes|lts)\b/iu.test(line)
    ) {
      if (inSupportSection || /\b(?:no longer supported|end.of.life|end.of.support)\b/iu.test(line)) return "list";
    }
  }
}

export function findCandidates(packages: readonly ResolvedPackage[], repositories: readonly RepositoryObservation[]) {
  const sources = new Map(repositories.map((repo) => [repo.name.toLowerCase(), repo]));
  const candidates = new Map<
    string,
    {
      registry: PackageRegistry;
      package: string;
      repository: string;
      repositoryId: number;
      registrySource: string;
      weeklyDownloads: number;
      downloadsSource: string;
      evidence: string;
      evidenceFormat: "table" | "list";
      contributionGuide?: string;
      outsidePullRequest?: string;
      acceptsOutsidePullRequests: boolean;
    }
  >();
  for (const pkg of [...packages].sort(
    (a, b) => b.weeklyDownloads - a.weeklyDownloads || a.package.localeCompare(b.package, "en"),
  )) {
    const repo = sources.get(pkg.repository.toLowerCase());
    if (!repo || repo.archived || repo.fork || !/^[a-f0-9]{40}$/u.test(repo.commit)) continue;
    const key = repo.name.toLowerCase();
    if (key.startsWith("velella-sh/") || candidates.has(key)) continue;
    for (const { path, markdown } of repo.files) {
      const format = detectSupport(markdown);
      if (!format) continue;
      const link = (file: string) =>
        `https://github.com/${repo.name}/blob/${repo.commit}/${file.split("/").map(encodeURIComponent).join("/")}`;
      candidates.set(key, {
        registry: pkg.registry,
        package: pkg.package,
        repository: repo.name,
        repositoryId: repo.id,
        registrySource: pkg.registrySource,
        weeklyDownloads: pkg.weeklyDownloads,
        downloadsSource: pkg.downloadsSource,
        evidence: link(path),
        evidenceFormat: format,
        ...(repo.contributionGuide ? { contributionGuide: link(repo.contributionGuide) } : {}),
        ...(repo.outsidePullRequest ? { outsidePullRequest: repo.outsidePullRequest } : {}),
        acceptsOutsidePullRequests: !!repo.contributionGuide && !!repo.outsidePullRequest,
      });
      break;
    }
  }
  return [...candidates.values()];
}

async function resolve(input: PackageInput): Promise<ResolvedPackage | undefined> {
  const url =
    input.registry === "npm"
      ? registryUrl(input.package)
      : `https://pypi.org/pypi/${encodeURIComponent(input.package)}/json`;
  const response = await readPublic(url, undefined, true);
  if (response.status === 404) return undefined;
  const repository = repositoryFromMetadata(input.registry, JSON.parse(response.body));
  if (repository) return { ...input, repository, registrySource: url };
}

const documents = [
  "SECURITY.md",
  ".github/SECURITY.md",
  "docs/SECURITY.md",
  "SECURITY.rst",
  "README.md",
  "README.rst",
  "SUPPORT.md",
  "docs/support.md",
  "doc/support.md",
  "docs/releases.md",
  "CONTRIBUTING.md",
  ".github/CONTRIBUTING.md",
];

type Repository = {
  nameWithOwner: string;
  databaseId: number;
  isArchived: boolean;
  isFork: boolean;
  defaultBranchRef?: { target?: { oid?: string } };
  pullRequests?: { nodes?: Array<{ authorAssociation: string; mergedAt?: string; url: string }> };
} & Record<`f${number}`, { text?: string } | null>;

function queryRepositories(slugs: string[], checkedAt: string): RepositoryObservation[] {
  const fileFields = documents
    .map((path, index) => `f${index}: object(expression:${JSON.stringify(`HEAD:${path}`)}) { ... on Blob { text } }`)
    .join(" ");
  const query = slugs
    .map((slug, index) => {
      const [owner, name] = slug.split("/");
      return `r${index}:repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}) {
      nameWithOwner databaseId isArchived isFork defaultBranchRef { target { oid } }
      pullRequests(first:20,states:MERGED,orderBy:{field:UPDATED_AT,direction:DESC}) {
        nodes { authorAssociation mergedAt url }
      }
      ${fileFields}
    }`;
    })
    .join(" ");
  const response = spawnSync("gh", ["api", "graphql", "-f", `query={${query}}`], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  const result = JSON.parse(response.stdout || "{}") as {
    data?: Record<string, Repository | null>;
    errors?: Array<{ type: string }>;
  };
  if (!result.data || result.errors?.some(({ type }) => type !== "NOT_FOUND")) {
    throw new Error("Cannot read repository evidence from GitHub GraphQL.", {
      cause: response.error ?? response.stderr,
    });
  }
  const cutoff = Date.parse(checkedAt) - 90 * 86_400_000;
  return Object.values(result.data).flatMap((repo) => {
    const commit = repo?.defaultBranchRef?.target?.oid;
    if (!repo || !commit || repo.isArchived || repo.isFork) return [];
    const files = documents.flatMap((path, index) => {
      const markdown = repo[`f${index}`]?.text;
      return markdown ? [{ path, markdown }] : [];
    });
    const contributionGuide = files.find(({ path }) => path.endsWith("CONTRIBUTING.md"))?.path;
    const outside = repo.pullRequests?.nodes?.find(
      ({ authorAssociation, mergedAt }) =>
        !!mergedAt &&
        Date.parse(mergedAt) >= cutoff &&
        /^(?:CONTRIBUTOR|FIRST_TIMER|FIRST_TIME_CONTRIBUTOR|NONE)$/u.test(authorAssociation),
    );
    return [
      {
        name: repo.nameWithOwner,
        id: repo.databaseId,
        commit,
        archived: repo.isArchived,
        fork: repo.isFork,
        files: files.filter(({ path }) => !path.endsWith("CONTRIBUTING.md")),
        ...(contributionGuide ? { contributionGuide } : {}),
        ...(outside ? { outsidePullRequest: outside.url } : {}),
      },
    ];
  });
}

async function main(args: string[]) {
  const [rankingPath, outputPath = "tools/declared/candidates.json"] = args;
  if (!rankingPath || args.length > 2) throw new Error("Usage: find-candidates <download-ranking.json> [output.json]");
  const input = JSON.parse(await readFile(rankingPath, "utf8")) as PackageInput[];
  if (
    !Array.isArray(input) ||
    input.some(
      (entry) =>
        !entry.package ||
        !["npm", "pypi"].includes(entry.registry) ||
        !Number.isSafeInteger(entry.weeklyDownloads) ||
        entry.weeklyDownloads < 0 ||
        !/^https:\/\//u.test(entry.downloadsSource),
    )
  )
    throw new Error("Expected npm and PyPI rankings with weekly download counts.");
  const seeds = new Set<string>();
  for (const [registry, packages] of Object.entries(ruledPackages)) {
    for (const name of packages) seeds.add(`${registry}:${name}`);
  }
  const ranking = [...input].sort((a, b) => b.weeklyDownloads - a.weeklyDownloads);
  const shortlist = new Map<string, PackageInput>();
  for (const registry of ["npm", "pypi"] as const) {
    const rows = ranking.filter((entry) => entry.registry === registry);
    for (const row of [
      ...rows.slice(0, 550),
      ...rows.filter((entry) => seeds.has(`${entry.registry}:${entry.package}`)),
    ]) {
      shortlist.set(`${row.registry}:${row.package}`, row);
    }
  }
  const packages: ResolvedPackage[] = [];
  const selected = [...shortlist.values()];
  for (let start = 0; start < selected.length; start += 8) {
    for (const result of await Promise.all(selected.slice(start, start + 8).map(resolve))) {
      if (result) packages.push(result);
    }
    await delay(800);
  }
  const repositories: RepositoryObservation[] = [];
  const slugs = [...new Set(packages.map((pkg) => pkg.repository.toLowerCase()))];
  const checkedAt = new Date().toISOString().slice(0, 10);
  for (let start = 0; start < slugs.length; start += 6) {
    repositories.push(...queryRepositories(slugs.slice(start, start + 6), checkedAt));
    await delay(1_000);
  }
  await writeFile(
    outputPath,
    `${JSON.stringify({ checkedAt, candidates: findCandidates(packages, repositories) }, null, 2)}\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  });
}
