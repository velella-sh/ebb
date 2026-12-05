import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { deprecatedRanges, nugetVersions } from "./nuget-deprecation.js";
import type { NuGetObservation } from "./nuget-deprecation.js";
import { liveContext } from "./run.js";
import { NUGET_TOP_PATH, parseNugetSelection } from "./selection/nuget-top.js";
import type { ImporterContext } from "./types.js";

const output = process.argv[2];
if (!output) throw new Error("Usage: nuget-audit <observations.json>");

const selection = parseNugetSelection(JSON.parse(await readFile(NUGET_TOP_PATH, "utf8")));
const live = liveContext();
const context: ImporterContext = {
  now: live.now,
  async fetchText(url, options) {
    await sleep(250);
    return live.fetchText(url, options);
  },
};

const observations: NuGetObservation[] = [];
for (const { id, latestDeprecated } of selection.packages) {
  if (!latestDeprecated) continue;
  const ranges = deprecatedRanges(await nugetVersions(context, id)).map(({ reasons, alternatePackage, versions }) => ({
    reasons,
    ...(alternatePackage ? { alternatePackage } : {}),
    versions,
  }));
  observations.push({ id, ranges });
}

const rows = observations.map((observation) => `    ${JSON.stringify(observation)}`).join(",\n");
await writeFile(
  output,
  `{\n  "selectionDate": ${JSON.stringify(selection.date)},\n  "observations": [\n${rows}\n  ]\n}\n`,
);
