import { createHash } from "node:crypto";
import { NPM_NAME } from "../importers/npm.js";
import { normalizeProject, PYPI_NAME } from "../importers/pypi.js";
import { readPublic } from "./top-flags.js";

export const TOP_N = 1_000;
export const catalogs = {
  npm: ["ConorsCode/open-dependency-risk", "data/packages.json"],
  pypi: ["hugovk/top-pypi-packages", "top-pypi-packages-30-days.min.json"],
} as const;

export type PackageRegistry = keyof typeof catalogs;
export const packageRegistries = ["npm", "pypi"] as const;

export interface TopPackage {
  name: string;
  rank: number;
}

export interface TopList {
  registry: PackageRegistry;
  sourceUrl: string;
  sourceDate: string;
  fetchedAt: string;
  sha256: string;
  packages: TopPackage[];
}

function npmNames(json: string): string[] {
  const rows = JSON.parse(json) as { ecosystem?: unknown; name?: unknown }[];
  if (!Array.isArray(rows)) throw new Error("Missing npm ranking rows.");
  return rows
    .filter(({ ecosystem }) => ecosystem === "npm")
    .map(({ name }) => {
      if (typeof name !== "string" || !NPM_NAME.test(name)) throw new Error("Invalid npm ranking row.");
      return name.toLowerCase();
    });
}

function pypiNames(json: string): string[] {
  const { rows } = JSON.parse(json) as { rows?: { project?: unknown }[] };
  if (!Array.isArray(rows)) throw new Error("Missing PyPI ranking rows.");
  return rows.map(({ project }) => {
    if (typeof project !== "string" || !PYPI_NAME.test(project)) throw new Error("Invalid PyPI ranking row.");
    return normalizeProject(project);
  });
}

export function snapshot(
  registry: PackageRegistry,
  raw: string,
  sourceUrl: string,
  sourceDate: string,
  fetchedAt: string,
  limit = TOP_N,
): TopList {
  const names = [...new Set(registry === "npm" ? npmNames(raw) : pypiNames(raw))];
  if (!Number.isSafeInteger(limit) || limit < 1 || names.length < limit) {
    throw new Error(`${sourceUrl} supplies ${names.length} unique packages; expected at least ${limit}.`);
  }
  return {
    registry,
    sourceUrl,
    sourceDate,
    fetchedAt,
    sha256: createHash("sha256").update(raw).digest("hex"),
    packages: names.slice(0, limit).map((name, index) => ({ name, rank: index + 1 })),
  };
}

export async function fetchTopList(registry: PackageRegistry, limit: number): Promise<TopList> {
  const [repo, file] = catalogs[registry];
  const api = `https://api.github.com/repos/${repo}/commits?path=${file}&per_page=1`;
  const [{ sha, commit } = {}] = JSON.parse((await readPublic(api)).body) as {
    sha?: string;
    commit?: { committer?: { date?: string } };
  }[];
  const sourceDate = commit?.committer?.date?.slice(0, 10);
  if (!sha || !/^[\da-f]{40}$/u.test(sha) || !sourceDate) throw new Error(`Invalid source revision at ${api}.`);
  const url = `https://raw.githubusercontent.com/${repo}/${sha}/${file}`;
  const { body, fetchedAt } = await readPublic(url);
  try {
    return snapshot(registry, body, url, sourceDate, fetchedAt, limit);
  } catch (error) {
    throw new Error(`Cannot snapshot ranking from ${url}.`, { cause: error });
  }
}
