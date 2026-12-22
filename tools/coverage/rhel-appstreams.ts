import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { RegistryV2 } from "../../src/registry.js";
import {
  RHEL_APPSTREAMS_BASELINE_PATH,
  RHEL_APPSTREAMS_RECORDING_PATH,
  RHEL_APPSTREAMS_SNAPSHOTS_PATH,
  parseRetiredRollingPage,
  parseRhelAppstreamsPage,
  parseRhelPlatforms,
  readRhelAppstreamsBaseline,
  readRhelAppstreamsSnapshots,
  rhelAppstreamsCoverageReport,
  rhelAppstreamsImporter,
} from "../importers/rhel-appstreams.js";
import { readRecording, replayContext } from "../importers/recording.js";
import { execute } from "../importers/run.js";
import { readRhelAppstreamsSelection, rhelAppstreamsSources } from "../importers/selection/rhel-appstreams.js";

export const RHEL_APPSTREAMS_COVERAGE = "metrics/coverage/rhel-appstreams.json";

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { out: { type: "string" } } });
  const [selection, baseline, snapshotsFile, registry] = await Promise.all([
    readRhelAppstreamsSelection(),
    readRhelAppstreamsBaseline(RHEL_APPSTREAMS_BASELINE_PATH),
    readRhelAppstreamsSnapshots(RHEL_APPSTREAMS_SNAPSHOTS_PATH),
    readFile("registry/distro.json", "utf8").then((text) => JSON.parse(text) as RegistryV2),
  ]);
  const recording = await readRecording(RHEL_APPSTREAMS_RECORDING_PATH);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    if (!response?.body) throw new Error(`The recording has no response for ${input.url}.`);
    if (createHash("sha256").update(response.body).digest("hex") !== input.sha256)
      throw new Error(`The recorded response for ${input.url} does not match the frozen input digest.`);
  }
  const context = replayContext(recording);
  const appstreamsBody = await context.fetchText(rhelAppstreamsSources.appstreams.url, { accept: "text/html" });
  const retiredBody = await context.fetchText(rhelAppstreamsSources.retiredRolling.url, { accept: "text/html" });
  const lifecycleBody = await context.fetchText(rhelAppstreamsSources.lifecycle.url);
  const unused = context.unused();
  if (unused.length)
    throw new Error(
      `The recording has responses the importer no longer reads: ${unused.map(({ url }) => url).join(", ")}`,
    );
  const importer = rhelAppstreamsImporter(selection);
  const first = await execute(importer, { replay: RHEL_APPSTREAMS_RECORDING_PATH });
  const second = await execute(importer, { replay: RHEL_APPSTREAMS_RECORDING_PATH });
  const report = rhelAppstreamsCoverageReport({
    selection,
    baseline,
    snapshots: snapshotsFile,
    appstreams: parseRhelAppstreamsPage(appstreamsBody),
    retired: parseRetiredRollingPage(retiredBody),
    platforms: parseRhelPlatforms(lifecycleBody),
    registry,
    measuredAt: selection.capturedAt,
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
