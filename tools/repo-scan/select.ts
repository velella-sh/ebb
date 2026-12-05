import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const pools = {
  npm: ["language:JavaScript", "language:TypeScript"],
  pypi: ["language:Python"],
  go: ["language:Go"],
  jvm: ["language:Java", "language:Kotlin", "language:Groovy"],
  docker: ["language:Dockerfile", "topic:docker"],
} as const;

type Group = keyof typeof pools;
const groups = Object.keys(pools) as Group[];

type Listing = {
  full_name: string;
  node_id: string;
  description: string | null;
  private: boolean;
  fork: boolean;
  archived: boolean;
  mirror_url: string | null;
  stargazers_count: number;
  topics: string[];
};

interface Commit {
  sha: string;
  files: string[];
}

interface SearchPage {
  qualifier: string;
  total: number;
  repositories: Listing[];
}

export interface SelectionSnapshot {
  selectedOn: string;
  pages: SearchPage[];
  commits: Record<string, Commit | null>;
}

export interface RepositoryPin {
  repository: string;
  manifestType: Group;
  manifest: string;
  sha: string;
  stars: number;
  selectedOn: string;
}

const manifestPatterns: Record<Group, RegExp> = {
  npm: /^package\.json$/,
  pypi: /^(pyproject\.toml|setup\.py|setup\.cfg|requirements\.txt)$/,
  go: /^go\.mod$/,
  jvm: /^(pom\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?)$/,
  docker: /^Dockerfile$/,
};

function eligible(item: Listing): boolean {
  const [owner, name] = item.full_name.toLowerCase().split("/");
  return (
    !item.private &&
    !item.fork &&
    !item.archived &&
    !item.mirror_url &&
    owner !== "velella-sh" &&
    !/(?:^|[-_.])awesome(?:[-_.]|$)/u.test(name ?? "") &&
    !item.topics.includes("awesome-list") &&
    !/\b(?:(?:unofficial|read-only|github|git|upstream) mirror|mirror (?:of|repository))\b/iu.test(
      item.description ?? "",
    )
  );
}

function candidates(snapshot: SelectionSnapshot, group: Group): Listing[] {
  const entries = snapshot.pages.filter((page) => (pools[group] as readonly string[]).includes(page.qualifier));
  const distinct = new Map(
    entries.flatMap((page) => page.repositories).map((listing) => [listing.full_name.toLowerCase(), listing]),
  );
  return [...distinct.values()].sort(
    (a, b) => b.stargazers_count - a.stargazers_count || a.full_name.localeCompare(b.full_name, "en"),
  );
}

export function selectRepositories(
  snapshot: SelectionSnapshot,
  count = 10,
  resolve = (listing: Listing) => snapshot.commits[listing.full_name],
): RepositoryPin[] {
  const selected: RepositoryPin[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    const next: RepositoryPin[] = [];
    for (const item of candidates(snapshot, group)) {
      if (!eligible(item) || seen.has(item.full_name.toLowerCase())) continue;
      const commit = resolve(item);
      if (commit === undefined) throw new Error(`Missing default-branch observation for ${item.full_name}`);
      const manifest = commit?.files.find((file) => manifestPatterns[group].test(file));
      if (!commit || !manifest) continue;
      if (!/^[a-f0-9]{40}$/u.test(commit.sha)) throw new Error(`Invalid commit for ${item.full_name}`);
      next.push({
        repository: item.full_name,
        manifestType: group,
        manifest,
        sha: commit.sha,
        stars: item.stargazers_count,
        selectedOn: snapshot.selectedOn,
      });
      seen.add(item.full_name.toLowerCase());
      if (next.length === count) break;
    }
    if (next.length !== count)
      throw new Error(`Only ${next.length} eligible ${group} repositories in the search responses`);
    for (const page of snapshot.pages.filter((entry) =>
      (pools[group] as readonly string[]).includes(entry.qualifier),
    )) {
      if (page.total > page.repositories.length && page.repositories.at(-1)!.stargazers_count >= next.at(-1)!.stars) {
        throw new Error(`Search page ${page.qualifier} ends at or above the selection threshold; collect more results`);
      }
    }
    selected.push(...next);
  }
  return selected;
}

function gh<T>(...args: string[]): T {
  return JSON.parse(execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 })) as T;
}

function trimRecordedResponse(snapshot: SelectionSnapshot, pins: RepositoryPin[]): SelectionSnapshot {
  const cutoff = new Map(pins.map((pin) => [pin.manifestType, pin.stars]));
  const pages = snapshot.pages.map((page) => {
    const group = groups.find((candidate) => (pools[candidate] as readonly string[]).includes(page.qualifier));
    const boundary = group && cutoff.get(group);
    if (boundary === undefined) throw new Error(`No selection cutoff for ${page.qualifier}`);
    const firstBelow = page.repositories.findIndex((repository) => repository.stargazers_count < boundary);
    return firstBelow === -1 ? page : { ...page, repositories: page.repositories.slice(0, firstBelow + 1) };
  });
  return { ...snapshot, pages };
}

function recordSelection(selectedOn: string): SelectionSnapshot {
  const pages = Object.values(pools).flatMap((qualifiers) =>
    qualifiers.map((qualifier) => {
      const query = encodeURIComponent(`${qualifier} is:public fork:false archived:false -org:velella-sh`);
      const response = gh<{ incomplete_results: boolean; total_count: number; items: Listing[] }>(
        `search/repositories?q=${query}&sort=stars&order=desc&per_page=100`,
        "--jq",
        "{incomplete_results,total_count,items:[.items[]|{full_name,node_id,description,private,fork,archived,mirror_url,stargazers_count,topics}]}",
      );
      if (response.incomplete_results) throw new Error(`GitHub returned an incomplete search for ${qualifier}`);
      return { qualifier, total: response.total_count, repositories: response.items };
    }),
  );
  const snapshot: SelectionSnapshot = { selectedOn, pages, commits: {} };
  const pins = selectRepositories(snapshot, 10, (item) => {
    if (Object.hasOwn(snapshot.commits, item.full_name)) return snapshot.commits[item.full_name];
    const query =
      "query($id:ID!){node(id:$id){... on Repository{defaultBranchRef{target{... on Commit{oid tree{entries{name type}}}}}}}}";
    type Target = { oid: string; tree: { entries: { name: string; type: string }[] } };
    const response = gh<{ data: { node: { defaultBranchRef: { target: Target } | null } | null } }>(
      "graphql",
      "-f",
      `query=${query}`,
      "-f",
      `id=${item.node_id}`,
    );
    const target = response.data.node?.defaultBranchRef?.target;
    const commit = target
      ? {
          sha: target.oid,
          files: target.tree.entries
            .filter(
              (entry) =>
                entry.type === "blob" && Object.values(manifestPatterns).some((pattern) => pattern.test(entry.name)),
            )
            .map((entry) => entry.name)
            .sort(),
        }
      : null;
    snapshot.commits[item.full_name] = commit;
    return commit;
  });
  return trimRecordedResponse(snapshot, pins);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, input, output] = process.argv.slice(2);
  if (!input || !output || !["record", "replay"].includes(command ?? "")) {
    throw new Error("Usage: select.js record|replay <search.json> <repos.json>");
  }
  const snapshot =
    command === "record"
      ? recordSelection(new Date().toISOString().slice(0, 10))
      : (JSON.parse(readFileSync(input, "utf8")) as SelectionSnapshot);
  if (command === "record") writeFileSync(input, `${JSON.stringify(snapshot, null, 2)}\n`);
  writeFileSync(output, `${JSON.stringify(selectRepositories(snapshot), null, 2)}\n`);
}
