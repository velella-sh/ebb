import { httpTransport } from "../kit/http.js";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { requiredGoModules } from "../go-mod.js";

export const GO_TOP_FILE = "tools/importers/selection/go-top.json";
export const GO_RANK_LIMIT = 3_000;
const SEARCH_LIMIT = 1_000;
const SEARCH_QUERY = "language:go is:public";

interface GoRoot {
  repository: string;
  branch: string;
  body?: string;
}

export interface GoSelection {
  observedAt: string;
  search: { query: string; requested: number; repositories: number; rootManifests: number; complete: boolean };
  retractionEvent: "deprecated";
  modules: { module: string; repositories: number }[];
  repositories: { repository: string; branch: string; sha256?: string }[];
}

export function rankGoModules(roots: readonly GoRoot[], observedAt: string): GoSelection {
  const repositories = [...new Map(roots.map((root) => [root.repository, root])).values()];
  const counts = new Map<string, number>();
  for (const root of repositories) {
    if (root.body === undefined) continue;
    for (const module of requiredGoModules(root.body)) counts.set(module, (counts.get(module) ?? 0) + 1);
  }
  return {
    observedAt,
    search: {
      query: SEARCH_QUERY,
      requested: SEARCH_LIMIT,
      repositories: repositories.length,
      rootManifests: repositories.filter((root) => root.body !== undefined).length,
      complete: repositories.length === SEARCH_LIMIT,
    },
    retractionEvent: "deprecated",
    modules: [...counts.entries()]
      .map(([module, repositories]) => ({ module, repositories }))
      .sort((a, b) => b.repositories - a.repositories || (a.module < b.module ? -1 : a.module > b.module ? 1 : 0))
      .slice(0, GO_RANK_LIMIT),
    repositories: repositories.map(({ repository, branch, body }) => ({
      repository,
      branch,
      ...(body !== undefined && { sha256: createHash("sha256").update(body).digest("hex") }),
    })),
  };
}

export async function readGoSelection(path = GO_TOP_FILE): Promise<GoSelection> {
  return JSON.parse(await readFile(path, "utf8")) as GoSelection;
}

interface SearchResult {
  incomplete_results: boolean;
  items: { full_name: string; default_branch: string; private: boolean }[];
}

export async function refreshGoSelection(
  token: string,
  fetcher?: typeof fetch,
  observedAt = new Date().toISOString().slice(0, 10),
) {
  const transport = httpTransport({ request: fetcher });
  const search = new Map<string, string>();
  for (let page = 1; page <= SEARCH_LIMIT / 100; page++) {
    const url = new URL("https://api.github.com/search/repositories");
    url.search = new URLSearchParams({
      q: SEARCH_QUERY,
      sort: "stars",
      order: "desc",
      per_page: "100",
      page: String(page),
    }).toString();
    const { response, body } = await transport.read(url, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Go repository search page ${page} failed: HTTP ${response.status}.`);
    const pageData = JSON.parse(body) as SearchResult;
    if (pageData.incomplete_results || pageData.items.length !== 100)
      throw new Error(`Incomplete GitHub search page ${page}.`);
    for (const candidate of pageData.items) {
      if (candidate.private !== false)
        throw new Error(`Go repository search page ${page} included a non-public result.`);
      search.set(candidate.full_name, candidate.default_branch);
    }
  }
  if (search.size !== SEARCH_LIMIT) throw new Error(`GitHub returned only ${search.size} unique Go repositories.`);

  const roots: GoRoot[] = [];
  const repositories = [...search];
  for (let index = 0; index < repositories.length; index += 4) {
    const batch = repositories.slice(index, index + 4).map(async ([repository, branch], position): Promise<GoRoot> => {
      await delay(position * 250);
      const encodedBranch = branch.split("/").map(encodeURIComponent).join("/");
      const url = `https://raw.githubusercontent.com/${repository}/refs/heads/${encodedBranch}/go.mod`;
      const { response, body } = await transport.read(url, { signal: AbortSignal.timeout(15_000) });
      if (response.status === 404 || response.status === 410) return { repository, branch };
      if (!response.ok) throw new Error(`${repository} root manifest failed: HTTP ${response.status}.`);
      return { repository, branch, body };
    });
    roots.push(...(await Promise.all(batch)));
    await delay(250);
  }
  return rankGoModules(roots, observedAt);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1) throw new Error("Usage: node dist/tools/importers/selection/go-top.js [output.json]");
  if (!process.env.GH_TOKEN) throw new Error("GH_TOKEN is required to refresh the GitHub Go selection.");
  const selection = await refreshGoSelection(process.env.GH_TOKEN);
  await writeFile(args[0] ?? GO_TOP_FILE, JSON.stringify(selection, null, 2) + "\n");
  console.log(`Ranked ${selection.modules.length} modules from ${selection.search.rootManifests} root go.mod files.`);
}
