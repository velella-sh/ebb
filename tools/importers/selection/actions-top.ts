import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isoDate } from "../canonical.js";
import { liveContext } from "../run.js";
import { fetchJson, ImporterError, type ImporterContext } from "../types.js";

export const GITHUB_API = "https://api.github.com";
export const githubJson = { accept: "application/vnd.github+json", redirect: "same-origin" } as const;
export const actionRepository = /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/;
const topics = ["github-actions", "github-action", "actions"];
const manifests = ["action.yml", "action.yaml"] as const;
export const actionSelectionPath = "tools/importers/selection/actions-top.json";
export const archiveEvent = "end-of-life";

export interface ActionSelection {
  schemaVersion: "ebb.actions-top.v1";
  selectedAt: string;
  archiveEvent: typeof archiveEvent;
  topics: { topic: string; repositories: number; archived: number }[];
  repositories: string[];
  archived: string[];
  missingManifest: string[];
}

interface SearchResult {
  total_count: number;
  incomplete_results: boolean;
  items: { full_name: string; archived: boolean }[];
}

interface Repository {
  isArchived: boolean;
  defaultBranchRef: { name: string } | null;
  yml: { __typename: string } | null;
  yaml: { __typename: string } | null;
}

function repositoryName(value: string): string {
  const name = value.toLowerCase();
  if (!actionRepository.test(name)) throw new Error(`Invalid Action repository: ${value}`);
  return name;
}

export async function inspectActions(
  context: ImporterContext,
  names: readonly string[],
  fallback?: "archived" | "all",
): Promise<Map<string, Repository>> {
  const repositories = new Map<string, Repository>();
  // GitHub offers a REST budget of 1,000 requests per repository per hour in Actions.
  // Batch root-file lookups to keep a complete selection below even that budget.
  for (let offset = 0; offset < names.length; offset += 25) {
    const batch = names.slice(offset, offset + 25);
    const fields = batch.map((value, index) => {
      const [owner, name] = repositoryName(value).split("/");
      return `r${index}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
        isArchived defaultBranchRef { name }
        yml: object(expression: "HEAD:${manifests[0]}") { __typename }
        yaml: object(expression: "HEAD:${manifests[1]}") { __typename }
      }`;
    });
    const result = await fetchJson<{ data?: Record<string, Repository | null>; errors?: { type?: string }[] }>(
      context,
      `${GITHUB_API}/graphql`,
      { ...githubJson, body: JSON.stringify({ query: `query { ${fields.join("\n")} }` }) },
    );
    if (!result.data || result.errors?.some((error) => error.type !== "NOT_FOUND")) {
      if (fallback) return inspectActionsRest(context, names, fallback === "archived");
      const types = result.errors?.map(({ type }) => type ?? "unknown").join(", ");
      throw new Error(`GitHub repository lookup failed; selection is incomplete (${types || "no data"}).`);
    }
    for (const [index, name] of batch.entries()) {
      const repo = result.data[`r${index}`];
      if (repo?.defaultBranchRef) repositories.set(name, repo);
    }
  }
  return repositories;
}

// The workflow token may have REST access to public metadata without GraphQL access to branch objects.
async function inspectActionsRest(context: ImporterContext, names: readonly string[], archivedOnly: boolean) {
  async function get<T>(url: string): Promise<T | undefined> {
    try {
      return await fetchJson<T>(context, url, githubJson);
    } catch (error) {
      if (error instanceof ImporterError && error.message.endsWith("HTTP 404")) return;
      throw error;
    }
  }

  const repositories = new Map<string, Repository>();
  for (const value of names) {
    const name = repositoryName(value);
    const url = `${GITHUB_API}/repos/${name}`;
    const detail = await get<{ full_name?: string; archived?: boolean; default_branch?: string }>(url);
    if (!detail) continue;
    if (
      typeof detail.full_name !== "string" ||
      typeof detail.archived !== "boolean" ||
      typeof detail.default_branch !== "string"
    ) {
      throw new ImporterError(`GitHub returned unexpected repository metadata for ${name}.`);
    }
    // A renamed repository is gone under its old name. An archived one still stops the run for a selection refresh.
    if (detail.full_name.toLowerCase() !== name) {
      if (archivedOnly && detail.archived)
        throw new ImporterError(`GitHub returned a different repository for ${name}; refresh the selection.`);
      continue;
    }
    const branch = detail.default_branch;
    const repo: Repository = { isArchived: detail.archived, defaultBranchRef: { name: branch }, yml: null, yaml: null };
    // Only archived candidates need root manifests for the weekly importer.
    if (!archivedOnly || detail.archived) {
      for (const [index, path] of manifests.entries()) {
        const manifest = await get<{ type?: string }>(`${url}/contents/${path}?ref=${encodeURIComponent(branch)}`);
        if (manifest?.type !== "file") continue;
        repo[index === 0 ? "yml" : "yaml"] = { __typename: "Blob" };
        break;
      }
    }
    repositories.set(name, repo);
  }
  return repositories;
}

export const hasManifest = (repo: Repository | undefined) =>
  repo?.yml?.__typename === "Blob" || repo?.yaml?.__typename === "Blob";

export async function buildActionSelection(
  context: ImporterContext,
  tracked: readonly string[],
): Promise<ActionSelection> {
  const carried = new Set(tracked.map(repositoryName));
  const names = new Set(carried);
  const measured = [];
  for (const topic of topics) {
    const matches = new Map<string, boolean>();
    // Search only returns the first 1,000 matches. Split oversized star ranges.
    async function collect(min: number, max?: number): Promise<void> {
      const range = max === undefined ? `>=${min}` : `${min}..${max}`;
      const query = encodeURIComponent(`topic:${topic} stars:${range}`);
      const page = (number: number) =>
        fetchJson<SearchResult>(
          context,
          `${GITHUB_API}/search/repositories?q=${query}&sort=stars&order=asc&per_page=100&page=${number}`,
          githubJson,
        );
      const first = await page(1);
      if (first.incomplete_results) throw new Error(`GitHub returned an incomplete search for ${topic}.`);
      if (first.total_count > 1000) {
        const middle = max === undefined ? min * 2 : Math.floor((min + max) / 2);
        if (max === min) throw new Error(`More than 1,000 ${topic} repositories have ${min} stars.`);
        await collect(min, middle);
        await collect(middle + 1, max);
        return;
      }
      const found = new Set<string>();
      for (let number = 1; number <= Math.max(1, Math.ceil(first.total_count / 100)); number++) {
        const current = number === 1 ? first : await page(number);
        if (current.incomplete_results || current.total_count !== first.total_count)
          throw new Error(`GitHub results changed while paging ${topic}; retry selection.`);
        for (const item of current.items) {
          const name = repositoryName(item.full_name);
          found.add(name);
          matches.set(name, item.archived);
        }
      }
      if (found.size !== first.total_count)
        throw new Error(`GitHub pagination did not yield every ${topic} repository.`);
    }
    await collect(100);
    measured.push({ topic, repositories: matches.size, archived: [...matches.values()].filter(Boolean).length });
    for (const name of matches.keys()) names.add(name);
  }
  const sorted = [...names].sort();
  const repositories = await inspectActions(context, sorted);
  const selected = sorted.filter((name) => carried.has(name) || hasManifest(repositories.get(name)));
  return {
    schemaVersion: "ebb.actions-top.v1",
    selectedAt: isoDate(context.now),
    archiveEvent,
    topics: measured,
    repositories: selected,
    archived: selected.filter((name) => repositories.get(name)?.isArchived && hasManifest(repositories.get(name))),
    missingManifest: sorted.filter((name) => !hasManifest(repositories.get(name))),
  };
}

async function main() {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GitHub authentication is needed to refresh the Action selection.");
  const registry = JSON.parse(await readFile("registry/github-actions.json", "utf8")) as { rules: { purl: string }[] };
  const expected = JSON.parse(await readFile("tools/coverage/expected/github-actions-inventory.json", "utf8")) as {
    actions: Record<string, unknown>;
  };
  const tracked = [
    ...registry.rules
      .map(({ purl }) => /^pkg:github\/([^/]+\/[^/]+)$/.exec(purl)?.[1])
      .filter((name) => name !== undefined),
    ...Object.keys(expected.actions).map((name) => name.split("/").slice(0, 2).join("/")),
  ];
  const selection = await buildActionSelection(liveContext(new Date(), undefined, token), tracked);
  await writeFile(process.argv[2] ?? actionSelectionPath, `${JSON.stringify(selection, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  });
}
