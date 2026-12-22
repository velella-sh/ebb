import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { RegistryV2 } from "../../src/registry.js";
import {
  CARGO_YANKED_BASELINE_PATH,
  CARGO_YANKED_RECORDING_PATH,
  CARGO_YANKED_SNAPSHOTS_PATH,
  cargoYankedCoverageReport,
  readCargoYankedBaseline,
  readCargoYankedSnapshots,
  type CargoYankedCase,
} from "../importers/cargo-yanked.js";
import { readRecording, replayContext } from "../importers/recording.js";
import {
  cargoIndexUrl,
  cargoYankCorrectionsSummary,
  rustYankedImporter,
  snapshotCargoIndex,
  type CargoIndexSnapshot,
} from "../importers/rust-2.js";
import { execute } from "../importers/run.js";
import { CARGO_YANKED_SELECTION_PATH, readCargoYankedSelection } from "../importers/selection/cargo-yanked.js";

export const CARGO_YANKED_COVERAGE = "metrics/coverage/cargo-yanked.json";

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { out: { type: "string" } } });
  const [selection, baseline, snapshotsFile, registry, cases] = await Promise.all([
    readCargoYankedSelection(CARGO_YANKED_SELECTION_PATH),
    readCargoYankedBaseline(CARGO_YANKED_BASELINE_PATH),
    readCargoYankedSnapshots(CARGO_YANKED_SNAPSHOTS_PATH),
    readFile("registry/rust.json", "utf8").then((text) => JSON.parse(text) as RegistryV2),
    readFile("cases/rust.json", "utf8").then((text) => (JSON.parse(text) as { cases: CargoYankedCase[] }).cases),
  ]);
  const recording = await readRecording(CARGO_YANKED_RECORDING_PATH);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    if (!response?.body) throw new Error(`The recording has no response for ${input.url}.`);
    if (createHash("sha256").update(response.body).digest("hex") !== input.sha256)
      throw new Error(`The recorded response for ${input.url} does not match the frozen input digest.`);
  }
  const context = replayContext(recording);
  const snapshots: CargoIndexSnapshot[] = [];
  for (const entry of selection.crates) {
    const body = await context.fetchText(cargoIndexUrl(entry.name));
    snapshots.push(snapshotCargoIndex(entry.name, body, recording.recordedAt));
  }
  const unused = context.unused();
  if (unused.length)
    throw new Error(
      `The recording has responses the importer no longer reads: ${unused.map(({ url }) => url).join(", ")}`,
    );
  const importer = rustYankedImporter;
  const first = await execute(importer, { replay: CARGO_YANKED_RECORDING_PATH });
  const second = await execute(importer, { replay: CARGO_YANKED_RECORDING_PATH });
  const report = cargoYankedCoverageReport({
    selection,
    baseline,
    snapshots,
    registry,
    cases,
    measuredAt: selection.capturedAt,
    corrections: cargoYankCorrectionsSummary(snapshotsFile.snapshots),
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
