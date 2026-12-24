import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { RegistryV2 } from "../../src/registry.js";
import {
  PYPI_YANKED_BASELINE_PATH,
  PYPI_YANKED_RECORDING_PATH,
  PYPI_YANKED_SNAPSHOTS_PATH,
  pypiYankedCorrectionsSummary,
  pypiYankedCoverageReport,
  pypiYankedImporter,
  readPypiYankedBaseline,
  readPypiYankedSnapshots,
  snapshotPypiYankedProject,
  type PypiYankedCase,
  type PypiYankedSnapshot,
} from "../importers/pypi-yanked.js";
import { SIMPLE_JSON, simpleUrl } from "../importers/pypi.js";
import { readRecording, replayContext } from "../importers/recording.js";
import { execute } from "../importers/run.js";
import { PYPI_YANKED_SELECTION_PATH, readPypiYankedSelection } from "../importers/selection/pypi-yanked.js";

export const PYPI_YANKED_COVERAGE = "metrics/coverage/pypi-yanked.json";

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { out: { type: "string" } } });
  const [selection, baseline, snapshotsFile, registry, cases] = await Promise.all([
    readPypiYankedSelection(PYPI_YANKED_SELECTION_PATH),
    readPypiYankedBaseline(PYPI_YANKED_BASELINE_PATH),
    readPypiYankedSnapshots(PYPI_YANKED_SNAPSHOTS_PATH),
    readFile("tests/importers/recordings/pypi-yanked/registry.json", "utf8").then(
      (text) => JSON.parse(text) as RegistryV2,
    ),
    readFile("tests/importers/recordings/pypi-yanked/cases.json", "utf8").then(
      (text) => (JSON.parse(text) as { cases: PypiYankedCase[] }).cases,
    ),
  ]);
  const recording = await readRecording(PYPI_YANKED_RECORDING_PATH);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    if (!response?.body) throw new Error(`The recording has no response for ${input.url}.`);
    if (createHash("sha256").update(response.body).digest("hex") !== input.sha256)
      throw new Error(`The recorded response for ${input.url} does not match the frozen input digest.`);
  }
  const context = replayContext(recording);
  const snapshots: PypiYankedSnapshot[] = [];
  for (const entry of selection.packages) {
    const body = await context.fetchText(simpleUrl(entry.name), { accept: SIMPLE_JSON });
    snapshots.push(snapshotPypiYankedProject(entry.name, body, recording.recordedAt));
  }
  const unused = context.unused();
  if (unused.length)
    throw new Error(
      `The recording has responses the importer no longer reads: ${unused.map(({ url }) => url).join(", ")}`,
    );
  const importer = pypiYankedImporter(selection);
  const first = await execute(importer, { replay: PYPI_YANKED_RECORDING_PATH });
  const second = await execute(importer, { replay: PYPI_YANKED_RECORDING_PATH });
  const report = pypiYankedCoverageReport({
    selection,
    baseline,
    snapshots,
    registry,
    cases,
    measuredAt: selection.capturedAt,
    corrections: pypiYankedCorrectionsSummary(snapshotsFile),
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
