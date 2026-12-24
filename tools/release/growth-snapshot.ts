import { metric, metricItems } from "../metrics/header.js";
/** Record public adoption signals without requiring credentials. */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const repository = "https://github.com/velella-sh/ebb";
const packageName = "@velella/ebb";
const sources = {
  github: "https://api.github.com/repos/velella-sh/ebb",
  githubDependents: repository + "/network/dependents",
  npm: "https://registry.npmjs.org/" + encodeURIComponent(packageName),
  npmDownloads: "https://api.npmjs.org/downloads/point/last-week/" + packageName,
};

type PublicFetch = (url: string) => Promise<Response>;

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

async function readPublic<T>(fetcher: PublicFetch, url: string, decode: (response: Response) => Promise<T>) {
  try {
    const response = await fetcher(url);
    if (response.ok) return await decode(response);
  } catch {
    // A missing or unreadable source is recorded as null.
  }
  return null;
}

function dependentRepositories(html: string | null): number | null {
  // GitHub's public dependency graph labels this approximate count separately from dependent packages.
  if (!html?.includes(`<strong>${packageName}</strong>`)) return null;
  const match = html.match(
    /href="\/velella-sh\/ebb\/network\/dependents\?dependent_type=REPOSITORY">\s*(?:<svg\b[\s\S]*?<\/svg>\s*)?([\d,]+)\s+Repositor(?:y|ies)\s*<\/a>/u,
  );
  return match?.[1] === undefined ? null : count(Number(match[1].replaceAll(",", "")));
}

export async function growthSnapshot(now: Date, documentedIntegrations: number, fetcher: PublicFetch) {
  const [github, githubDependents, npm, downloads] = await Promise.all([
    readPublic(
      fetcher,
      sources.github,
      (response) => response.json() as Promise<{ stargazers_count?: unknown; forks_count?: unknown }>,
    ),
    readPublic(fetcher, sources.githubDependents, (response) => response.text()),
    readPublic(
      fetcher,
      sources.npm,
      (response) =>
        response.json() as Promise<{
          "dist-tags"?: { latest?: unknown };
          dependents?: unknown;
        }>,
    ),
    readPublic(
      fetcher,
      sources.npmDownloads,
      (response) =>
        response.json() as Promise<{
          downloads?: unknown;
          start?: string;
          end?: string;
        }>,
    ),
  ]);
  const recordedAt = now.toISOString();

  return {
    date: recordedAt.slice(0, 10),
    recordedAt,
    sources,
    stars: count(github?.stargazers_count),
    forks: count(github?.forks_count),
    npmLatest: typeof npm?.["dist-tags"]?.latest === "string" ? npm["dist-tags"].latest : null,
    npmWeeklyDownloads: count(downloads?.downloads),
    npmWeeklyDownloadWindow: downloads?.start && downloads.end ? { start: downloads.start, end: downloads.end } : null,
    githubDependentRepositories: dependentRepositories(githubDependents),
    npmDependentPackages: count(npm?.dependents),
    documentedIntegrations,
  };
}

const ownOwners = ["velella-sh", "arminazimi"];
const consumerQueries = [
  { kind: "dependency", terms: '"@velella/ebb" filename:package.json', match: /"@velella\/ebb"\s*:/u },
  { kind: "action", terms: '"velella-sh/ebb" path:.github/workflows', match: /uses:\s*["']?velella-sh\/ebb[@/]/u },
  { kind: "data-url", terms: '"velella.sh/ebb/api"', match: /velella\.sh\/ebb\/api/u },
];

interface SearchPage {
  total_count: number;
  incomplete_results: boolean;
  items: {
    html_url: string;
    repository: { full_name: string; owner: { login: string } };
    text_matches?: { fragment: string }[];
  }[];
}

/** Count public repositories outside our own that use Ebb. Code search is approximate. */
export async function consumerCount(now: Date, commit: string, search: PublicFetch) {
  const queries = [];
  for (const { kind, terms, match } of consumerQueries) {
    const query = [terms, ...ownOwners.map((owner) => "-user:" + owner)].join(" ");
    const evidence: { repository: string; url: string }[] = [];
    let page = 0;
    let body: SearchPage;
    // shortcut: no throttling; code search allows 10 requests a minute, so add a delay past about 900 hits.
    do {
      const url = "https://api.github.com/search/code?" + new URLSearchParams({ q: query, per_page: "100" });
      const response = await search(url + "&page=" + ++page);
      // A failed search must not be recorded as zero consumers.
      if (!response.ok) throw new Error(`Code search failed with HTTP ${response.status}: ${query}`);
      body = (await response.json()) as SearchPage;
      for (const { html_url, repository, text_matches } of body.items) {
        if (ownOwners.includes(repository.owner.login.toLowerCase())) continue;
        // Search ignores punctuation, so keep only hits whose text really contains the use.
        if (text_matches?.some(({ fragment }) => match.test(fragment)))
          evidence.push({ repository: repository.full_name, url: html_url });
      }
    } while (body.items.length === 100 && page < 10);
    queries.push({
      kind,
      query,
      hits: body.total_count,
      incomplete: body.incomplete_results || body.total_count > 1000,
      evidence,
    });
  }
  const consumers = [
    ...new Set(queries.flatMap(({ evidence }) => evidence.map(({ repository }) => repository))),
  ].sort();
  const report = {
    date: now.toISOString().slice(0, 10),
    commit,
    count: consumers.length,
    approximate: true,
    method:
      "Distinct public repositories found by GitHub code search with a matching dependency, Action use or data URL. " +
      "Private repositories, unindexed files and forks that search skips are not counted.",
    excludedOwners: ownOwners,
    consumers,
    queries,
  };
  return { ...metric(report), ...report };
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { stdout: { type: "boolean" }, consumers: { type: "boolean" } } });
  const format = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
  if (values.consumers) {
    const token = process.env["GH_TOKEN"];
    if (!token) throw new Error("GH_TOKEN is required for code search");
    const result = await consumerCount(
      new Date(),
      execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      (url) =>
        fetch(url, {
          signal: AbortSignal.timeout(30_000),
          headers: {
            accept: "application/vnd.github.text-match+json",
            authorization: "Bearer " + token,
            "user-agent": "ebb-growth-snapshot",
          },
        }),
    );
    if (values.stdout) {
      process.stdout.write(format(result));
      return;
    }
    const directory = new URL("../../../metrics/consumers/", import.meta.url);
    await mkdir(directory, { recursive: true });
    await writeFile(new URL(String(result.measuredAt).slice(0, 7) + ".json", directory), format(result));
    return;
  }
  const integrationsFile = new URL("../../../metrics/growth/integrations.json", import.meta.url);
  const integrations = metricItems(await readFile(integrationsFile, "utf8")) as { status: string }[];
  const snapshot = await growthSnapshot(
    new Date(),
    integrations.filter(({ status }) => status === "documented").length,
    (url) =>
      fetch(url, {
        signal: AbortSignal.timeout(10_000),
        headers: {
          accept: url.startsWith(repository) ? "text/html" : "application/json",
          "user-agent": "ebb-growth-snapshot",
        },
      }),
  );
  if (values.stdout) {
    process.stdout.write(format(snapshot));
    return;
  }
  const history = new URL("../../../metrics/growth/releases.json", import.meta.url);
  const entries = metricItems(await readFile(history, "utf8")) as unknown[];
  await writeFile(history, format(metric([...entries, snapshot])));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
