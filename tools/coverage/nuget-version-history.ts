import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { validateRegistryV2 } from "../../src/registry.js";
import {
  NUGET_VERSION_HISTORY_BASELINE_PATH,
  NUGET_VERSION_HISTORY_RECORDING_PATH,
  NUGET_VERSION_HISTORY_SNAPSHOTS_PATH,
  nugetCorrectionsSummary,
  nugetVersionHistoryCoverageReport,
  nugetVersionHistoryImporter,
  readNugetHistorySnapshotsFile,
  readNugetVersionHistoryBaseline,
  snapshotNugetRegistration,
  type NugetVersionHistoryCase,
} from "../importers/nuget-version-history.js";
import { readRecording, replayContext } from "../importers/recording.js";
import { execute } from "../importers/run.js";
import {
  NUGET_VERSION_HISTORY_SELECTION_PATH,
  readNugetVersionHistorySelection,
} from "../importers/selection/nuget-version-history.js";

export const NUGET_VERSION_HISTORY_COVERAGE = "metrics/coverage/nuget-version-history.json";

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { out: { type: "string" } } });
  const [selection, baseline, snapshotsFile, registryText, casesText] = await Promise.all([
    readNugetVersionHistorySelection(NUGET_VERSION_HISTORY_SELECTION_PATH),
    readNugetVersionHistoryBaseline(NUGET_VERSION_HISTORY_BASELINE_PATH),
    readNugetHistorySnapshotsFile(NUGET_VERSION_HISTORY_SNAPSHOTS_PATH),
    readFile("tests/importers/recordings/nuget-version-history/registry.json", "utf8"),
    readFile("tests/importers/recordings/nuget-version-history/cases.json", "utf8"),
  ]);
  const registry = validateRegistryV2(registryText);
  const cases = (JSON.parse(casesText) as { cases: NugetVersionHistoryCase[] }).cases;
  const recording = await readRecording(NUGET_VERSION_HISTORY_RECORDING_PATH);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    if (!response?.body) throw new Error(`The recording has no response for ${input.url}.`);
    if (createHash("sha256").update(response.body).digest("hex") !== input.sha256)
      throw new Error(`The recorded response for ${input.url} does not match the frozen input digest.`);
  }
  const context = replayContext(recording);
  const snapshots = [];
  for (const entry of selection.packages) snapshots.push(await snapshotNugetRegistration(context, entry.id));
  const unused = context.unused();
  if (unused.length)
    throw new Error(
      `The recording has responses the importer no longer reads: ${unused.map(({ url }) => url).join(", ")}`,
    );
  const importer = nugetVersionHistoryImporter({ selection });
  const first = await execute(importer, { replay: NUGET_VERSION_HISTORY_RECORDING_PATH });
  const second = await execute(importer, { replay: NUGET_VERSION_HISTORY_RECORDING_PATH });
  const report = nugetVersionHistoryCoverageReport({
    selection,
    baseline,
    snapshots,
    registry,
    cases,
    measuredAt: selection.capturedAt,
    corrections: nugetCorrectionsSummary(snapshotsFile),
    replayIdentical: JSON.stringify(first) === JSON.stringify(second),
  });
  const output = `${JSON.stringify(report, null, 2)}\n`;
  if (values.out === undefined) process.stdout.write(output);
  else await writeFile(values.out, output);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
