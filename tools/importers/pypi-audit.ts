import { readFile, rename, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../src/registry.js";
import type { PypiObservation } from "../coverage/pypi-inactive.js";
import type { TopList } from "../coverage/top-lists.js";
import { discoverPypiCandidates, PYPI_CANDIDATES } from "./pypi-candidates.js";
import { parsePypiSimpleDocument, pypiHttpContext } from "./pypi-http.js";
import { snapshotPypiYankedProject } from "./pypi-yanked.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { readPypiInactive } from "./pypi-inactive.js";
import { normalizeProject, SIMPLE_JSON, simpleUrl } from "./pypi.js";
import { liveContext } from "./run.js";
import { readPypiSelection } from "./selection/pypi-top.js";
import type { ImporterContext } from "./types.js";

export interface PypiObservations {
  date: string;
  selectionSha256: string;
  selection?: Pick<TopList, "sourceUrl" | "sourceDate" | "fetchedAt"> & { count: number };
  observations: PypiObservation[];
  dependencyParents?: Record<string, string>;
}

export async function capturePypiObservations(
  selection: TopList,
  context: ImporterContext,
  output: string,
  dependencyParents?: Record<string, string>,
) {
  const { sourceUrl, sourceDate, fetchedAt, packages } = selection;
  const ranking = { sourceUrl, sourceDate, fetchedAt, count: packages.length };
  const snapshot = await readFile(output, "utf8")
    .then((text) => JSON.parse(text) as PypiObservations)
    .catch((error: NodeJS.ErrnoException): PypiObservations => {
      if (error.code !== "ENOENT") throw error;
      return {
        date: context.now.toISOString().slice(0, 10),
        selectionSha256: selection.sha256,
        observations: [],
      };
    });
  const { observations } = snapshot;
  if (
    !isIsoDate(snapshot.date) ||
    snapshot.selectionSha256 !== selection.sha256 ||
    !Array.isArray(observations) ||
    observations.some(({ name }, index) => name !== selection.packages[index]?.name)
  ) {
    throw new Error("PyPI audit checkpoint does not match the pinned ranking prefix.");
  }

  snapshot.selection = ranking;
  if (dependencyParents) snapshot.dependencyParents = dependencyParents;

  async function saveCheckpoint() {
    const temporary = `${output}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + "\n");
    await rename(temporary, output);
  }

  try {
    for (const { name } of selection.packages.slice(observations.length)) {
      const observation: PypiObservation = { name };
      try {
        observation.evidence = await readPypiInactive(context, name);
      } catch (error) {
        const { message } = error as Error;
        if (/^(?:PyPI|Registry) scan paused:/u.test(message)) throw error;
        observation.errors = [message];
      }
      try {
        const body = await context.fetchText(simpleUrl(name), { accept: SIMPLE_JSON });
        const detail = parsePypiSimpleDocument(body);
        if (typeof detail.name !== "string" || normalizeProject(detail.name) !== normalizeProject(name)) {
          throw new Error(`Unexpected project name at ${simpleUrl(name)}.`);
        }
        const rawStatus = (detail["project-status"] as { status?: unknown } | undefined)?.status;
        if (rawStatus !== undefined && typeof rawStatus !== "string") {
          throw new Error(`Invalid project status at ${simpleUrl(name)}.`);
        }
        observation.status = rawStatus ?? "active";
        observation.yanked = snapshotPypiYankedProject(name, body, context.now.toISOString().slice(0, 10));
      } catch (error) {
        const { message } = error as Error;
        if (/^(?:PyPI|Registry) scan paused:/u.test(message)) throw error;
        (observation.errors ??= []).push(message);
      }
      observations.push(observation);
      if (observations.length % 50 === 0) await saveCheckpoint();
    }
  } finally {
    await saveCheckpoint();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2),
    options: { closure: { type: "string" } },
    allowPositionals: true,
  });
  const [output, cache] = positionals;
  if (!output || positionals.length > 2)
    throw new Error("Usage: pypi-audit <observations.json> [status-cache-directory] [--closure checkpoint-directory]");
  let context = pypiHttpContext(liveContext(), cache, undefined, undefined, true);
  const selection = await readPypiSelection();
  let dependencyParents: Record<string, string> | undefined;
  if (values.closure) {
    context = await scanCheckpoint(context, values.closure, `pypi-audit:v1:${selection.sha256}`, 60_000);
    const seeds = [...selection.packages.map(({ name }) => name), ...PYPI_CANDIDATES];
    const { names, parents } = await discoverPypiCandidates(seeds, context);
    selection.packages = names.map((name, index) => ({ name, rank: index + 1 }));
    dependencyParents = Object.fromEntries(parents);
  }
  await capturePypiObservations(selection, context, output, dependencyParents);
}
