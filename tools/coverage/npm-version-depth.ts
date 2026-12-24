import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import type { RegistryV2 } from "../../src/registry.js";
import {
  correctionsSummary,
  NPM_VERSION_DEPTH_BASELINE_PATH,
  NPM_VERSION_DEPTH_RECORDING_PATH,
  NPM_VERSION_DEPTH_SNAPSHOTS_PATH,
  npmVersionDepthCoverageReport,
  npmVersionDepthImporter,
  readNpmVersionDepthBaseline,
  readNpmVersionDepthSnapshots,
  snapshotNpmPackument,
  type NpmVersionDepthCase,
  type NpmVersionDepthSnapshot,
} from "../importers/npm-version-depth.js";
import { readPackument } from "../importers/npm-versions.js";
import { readRecording, replayContext } from "../importers/recording.js";
import { execute } from "../importers/run.js";
import {
  NPM_VERSION_DEPTH_SELECTION_PATH,
  readNpmVersionDepthSelection,
} from "../importers/selection/npm-version-depth.js";

export const NPM_VERSION_DEPTH_COVERAGE = "metrics/coverage/npm-version-depth.json";

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { out: { type: "string" } } });
  const [selection, baseline, snapshotsFile, registry, cases] = await Promise.all([
    readNpmVersionDepthSelection(NPM_VERSION_DEPTH_SELECTION_PATH),
    readNpmVersionDepthBaseline(NPM_VERSION_DEPTH_BASELINE_PATH),
    readNpmVersionDepthSnapshots(NPM_VERSION_DEPTH_SNAPSHOTS_PATH),
    readFile("tests/importers/recordings/npm-version-depth/registry.json", "utf8").then(
      (text) => JSON.parse(text) as RegistryV2,
    ),
    readFile("tests/importers/recordings/npm-version-depth/cases.json", "utf8").then(
      (text) => (JSON.parse(text) as { cases: NpmVersionDepthCase[] }).cases,
    ),
  ]);
  const recording = await readRecording(NPM_VERSION_DEPTH_RECORDING_PATH);
  const context = replayContext(recording);
  const snapshots: NpmVersionDepthSnapshot[] = [];
  for (const entry of selection.packages) {
    const packument = await readPackument(context, entry.name);
    if (!packument) throw new Error(`The recording has no packument for ${entry.name}.`);
    snapshots.push(snapshotNpmPackument(entry.name, packument, recording.recordedAt));
  }
  const unused = context.unused();
  if (unused.length)
    throw new Error(
      `The recording has responses the importer no longer reads: ${unused.map(({ url }) => url).join(", ")}`,
    );
  const importer = npmVersionDepthImporter(selection);
  const first = await execute(importer, { replay: NPM_VERSION_DEPTH_RECORDING_PATH });
  const second = await execute(importer, { replay: NPM_VERSION_DEPTH_RECORDING_PATH });
  const report = npmVersionDepthCoverageReport({
    selection,
    baseline,
    snapshots,
    registry,
    cases,
    measuredAt: selection.capturedAt,
    corrections: correctionsSummary(snapshotsFile),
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
