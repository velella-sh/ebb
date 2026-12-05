import { readFile, rename, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../src/registry.js";
import type { PypiObservation } from "../coverage/pypi-inactive.js";
import type { TopList } from "../coverage/top-lists.js";
import { pypiHttpContext } from "./pypi-http.js";
import { readPypiInactive } from "./pypi-inactive.js";
import { readPypiStatus } from "./pypi.js";
import { liveContext } from "./run.js";
import { readPypiSelection } from "./selection/pypi-top.js";
import type { ImporterContext } from "./types.js";

export interface PypiObservations {
  date: string;
  selectionSha256: string;
  selection?: Pick<TopList, "sourceUrl" | "sourceDate" | "fetchedAt"> & { count: number };
  observations: PypiObservation[];
}

export async function capturePypiObservations(selection: TopList, context: ImporterContext, output: string) {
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
        if (message.startsWith("PyPI scan paused:")) throw error;
        observation.errors = [message];
      }
      try {
        observation.status = (await readPypiStatus(context, name)) ?? "active";
      } catch (error) {
        const { message } = error as Error;
        if (message.startsWith("PyPI scan paused:")) throw error;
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
  const [, , output, cache] = process.argv;
  if (!output) throw new Error("Usage: pypi-audit <observations.json> [status-cache-directory]");
  await capturePypiObservations(await readPypiSelection(), pypiHttpContext(liveContext(), cache), output);
}
