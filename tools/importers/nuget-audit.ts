import { readFile, writeFile } from "node:fs/promises";
import { deprecatedRanges, scanNugetRegistrations } from "./nuget-deprecation.js";
import type { NuGetObservation } from "./nuget-deprecation.js";
import { liveContext } from "./run.js";
import { NUGET_TOP_PATH, parseNugetSelection } from "./selection/nuget-top.js";

const output = process.argv[2];
if (!output) throw new Error("Usage: nuget-audit <observations.json>");

const selection = parseNugetSelection(JSON.parse(await readFile(NUGET_TOP_PATH, "utf8")));
if (selection.packages.length !== selection.requested) throw new Error("NuGet selection is incomplete.");
const observations: NuGetObservation[] = await scanNugetRegistrations(
  liveContext(),
  selection.packages.map(({ id }) => id),
  (id, versions) => ({
    id,
    ranges: deprecatedRanges(versions).map(({ reasons, alternatePackage, versions }) => ({
      reasons,
      ...(alternatePackage ? { alternatePackage } : {}),
      versions,
    })),
  }),
);

const rows = observations.map((observation) => `    ${JSON.stringify(observation)}`).join(",\n");
await writeFile(
  output,
  `{\n  "schemaVersion": "ebb.metrics.v1",\n  "measuredAt": null,\n  "commit": null,\n  "selectionDate": ${JSON.stringify(selection.date)},\n  "observations": [\n${rows}\n  ]\n}\n`,
);
