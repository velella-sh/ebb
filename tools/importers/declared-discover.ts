import { metric } from "../metrics/header.js";
import { httpTransport } from "./kit/http.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { DECLARED_CANDIDATES } from "./declared-candidates.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { ImporterError, fetchJson } from "./types.js";
import type { ImporterContext } from "./types.js";

// Proposed stable URL in #870 and #939. Discovery does not fetch or validate the schema.
export const DECLARATION_SCHEMA_URL = "https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json";
const endpoint = "https://api.github.com/search/code";
const importer = "declared-discover";
const pageSize = 30;

interface SearchPage {
  repositoryIds: number[];
  incomplete: boolean;
  hasMore: boolean;
}

const isRepositoryId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;

export function searchUrl(schemaUrl: string, page: number): string {
  const schema = new URL(schemaUrl);
  if (
    schema.protocol !== "https:" ||
    schema.username ||
    schema.password ||
    schema.search ||
    schema.hash ||
    /[\s"]/u.test(schemaUrl)
  ) {
    throw new ImporterError("Use an HTTPS schema URL without credentials, a query or a fragment.");
  }
  if (!Number.isInteger(page) || page < 1 || page > Math.ceil(1000 / pageSize)) {
    throw new ImporterError("Use a GitHub code-search page from 1 to 34.");
  }
  const query = new URLSearchParams({ q: `"${schema.href}" in:file`, per_page: String(pageSize), page: String(page) });
  return `${endpoint}?${query}`;
}

/** Keep only the public repository IDs and pagination signals before anything can be recorded. */
export function publicSearchPage(value: unknown, page: number): SearchPage {
  const response = value as {
    total_count?: unknown;
    incomplete_results?: unknown;
    items?: { repository?: { id?: unknown; private?: unknown } }[];
  } | null;
  if (
    !response ||
    typeof response.total_count !== "number" ||
    !Number.isSafeInteger(response.total_count) ||
    response.total_count < 0 ||
    typeof response.incomplete_results !== "boolean" ||
    !Array.isArray(response.items)
  ) {
    throw new ImporterError("GitHub code search returned an invalid response.");
  }
  const repositoryIds: number[] = [];
  for (const item of response.items) {
    const repo = item?.repository;
    if (repo?.private === false && isRepositoryId(repo.id)) repositoryIds.push(repo.id);
  }
  return {
    repositoryIds: [...new Set(repositoryIds)].sort((a, b) => a - b),
    incomplete: response.incomplete_results,
    hasMore: Math.min(1000, response.total_count) > pageSize * page,
  };
}

export async function discoverDeclarations(context: ImporterContext, schemaUrl = DECLARATION_SCHEMA_URL, page = 1) {
  const result = await fetchJson<SearchPage>(context, searchUrl(schemaUrl, page));
  if (
    !result ||
    typeof result.incomplete !== "boolean" ||
    typeof result.hasMore !== "boolean" ||
    !Array.isArray(result.repositoryIds) ||
    !result.repositoryIds.every(isRepositoryId)
  ) {
    throw new ImporterError("Invalid recorded GitHub code search response.");
  }
  const known = new Set(DECLARED_CANDIDATES.map((candidate) => candidate.githubRepositoryId));
  const candidates = [...new Set(result.repositoryIds)]
    .sort((a, b) => a - b)
    .filter((id) => !known.has(id))
    .map((id) => `https://api.github.com/repositories/${id}`);
  return { schemaUrl, page, candidates, incomplete: result.incomplete, hasMore: result.hasMore };
}

function liveSearch(token: string): ImporterContext {
  const transport = httpTransport();
  return {
    now: new Date(),
    async fetchText(url) {
      const request = new URL(url);
      if (`${request.origin}${request.pathname}` !== endpoint || request.username || request.password) {
        throw new ImporterError("The GitHub token can only be used for GitHub code search.");
      }
      const { response, body } = await transport.read(request, {
        redirect: "error",
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        const limited = response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0";
        throw new ImporterError(`GitHub code search failed: HTTP ${response.status}${limited ? " (rate limit)" : ""}.`);
      }
      return JSON.stringify(publicSearchPage(JSON.parse(body), Number(request.searchParams.get("page"))));
    },
  };
}

/** Count the projects that publish a declaration today. This reads public registries and GitHub. */
async function baseline(out: string, limit?: number) {
  const { autoCandidates, readSelection } = await import("./declared-candidates.js");
  const { declaredBaseline } = await import("./declared-validate.js");
  const { liveContext } = await import("./run.js");
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const all = autoCandidates(await readSelection(root));
  const candidates = limit === undefined ? all : all.slice(0, limit);
  const context = liveContext(new Date(), undefined, process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN);
  // Read each candidate on its own: a network failure on one package is retried, then counted as unread, and never
  // stops the survey. Progress is saved beside the output so an interrupted run resumes where it stopped.
  type Part = Awaited<ReturnType<typeof declaredBaseline>>;
  const progressPath = `${out}.progress.json`;
  const saved = await readFile(progressPath, "utf8").then(
    (text) => JSON.parse(text) as { done: string[]; parts: Part[]; unread: { component: string; reason: string }[] },
    () => ({ done: [] as string[], parts: [] as Part[], unread: [] as { component: string; reason: string }[] }),
  );
  const parts = saved.parts;
  const unread = saved.unread;
  const done = new Set(saved.done);
  const pending = candidates.filter((candidate) => !done.has(`${candidate.ecosystem}:${candidate.name}`));
  const workers = Number(process.env.EBB_BASELINE_CONCURRENCY ?? 4);
  const save = () => writeFile(progressPath, JSON.stringify({ done: [...done], parts, unread })).catch(() => undefined);
  let next = 0;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < pending.length) {
        const candidate = pending[next++]!;
        let failure = "";
        let part: Part | undefined;
        for (let attempt = 0; attempt < 4 && !part; attempt++) {
          if (attempt) await new Promise((resolve) => setTimeout(resolve, [0, 2000, 8000, 20000][attempt]));
          try {
            part = await declaredBaseline(context, [candidate]);
          } catch (error) {
            failure = (error as Error).message.slice(0, 160);
          }
        }
        if (part) parts.push(part);
        else unread.push({ component: candidate.name, reason: failure });
        done.add(`${candidate.ecosystem}:${candidate.name}`);
        if (done.size % 200 === 0) await save();
      }
    }),
  );
  await save();
  const total = (pick: (part: (typeof parts)[number]) => number) => parts.reduce((sum, part) => sum + pick(part), 0);
  const result = {
    schemaVersion: "ebb.declared-baseline.v1",
    day: context.now.toISOString().slice(0, 10),
    candidates: candidates.length,
    read: total((part) => part.read),
    found: total((part) => part.found),
    valid: total((part) => part.valid),
    invalid: parts.flatMap((part) => part.invalid).sort((a, b) => a.component.localeCompare(b.component)),
    unread: [...unread].sort((a, b) => a.component.localeCompare(b.component)),
  };
  // A limited run is a sample of the first candidates, not the whole selection, and says so.
  const report = limit === undefined ? result : { ...result, sample: { limit, of: all.length } };
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(metric(report), null, 2)}\n`);
  return report;
}

export async function main(args: string[], token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN) {
  const { values } = parseArgs({
    args,
    options: {
      record: { type: "string" },
      replay: { type: "string" },
      "schema-url": { type: "string" },
      page: { type: "string" },
    },
  });
  const schema = values["schema-url"] ?? DECLARATION_SCHEMA_URL;
  const page = values.page === undefined ? 1 : Number(values.page);
  const discover = (context: ImporterContext) => discoverDeclarations(context, schema, page);
  if (values.record !== undefined && values.replay !== undefined) throw new ImporterError("Use --record or --replay.");
  if (values.replay !== undefined) {
    const recording = await readRecording(values.replay);
    if (recording.importer !== importer) throw new ImporterError(`Expected a ${importer} recording.`);
    return discover(replayContext(recording));
  }
  if (!token) throw new ImporterError("Set GH_TOKEN to the GitHub workflow token, or use --replay.");
  const context = liveSearch(token);
  if (values.record === undefined) return discover(context);
  const recorder = recordingContext(context);
  const report = await discover(recorder.context);
  await writeRecording(values.record, recorder.recording(importer));
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const flag = process.argv.indexOf("--baseline");
    const report =
      flag === -1
        ? await main(process.argv.slice(2))
        : await baseline(
            process.argv[flag + 1] ?? "metrics/declared/baseline.json",
            process.argv.includes("--limit") ? Number(process.argv[process.argv.indexOf("--limit") + 1]) : undefined,
          );
    console.log(JSON.stringify(metric(report), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
