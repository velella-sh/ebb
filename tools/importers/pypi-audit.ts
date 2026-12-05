import { writeFile } from "node:fs/promises";
import type { PypiObservation } from "../coverage/pypi-inactive.js";
import { pypiHttpContext } from "./pypi-http.js";
import { readPypiInactive } from "./pypi-inactive.js";
import { readPypiStatus } from "./pypi.js";
import { liveContext } from "./run.js";
import { readPypiSelection } from "./selection/pypi-top.js";

const [, , output, cache] = process.argv;
if (!output) throw new Error("Usage: pypi-audit <observations.json> [status-cache-directory]");
const context = pypiHttpContext(liveContext(), cache);
const selection = await readPypiSelection();
const observations: PypiObservation[] = [];
for (const { name } of selection.packages) {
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
}
await writeFile(
  output,
  JSON.stringify(
    {
      date: context.now.toISOString().slice(0, 10),
      selectionSha256: selection.sha256,
      observations,
    },
    null,
    2,
  ) + "\n",
);
