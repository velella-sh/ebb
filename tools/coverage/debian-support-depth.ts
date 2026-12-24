import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { validateRegistryV2 } from "../../src/registry.js";
import {
  analyzeDebianSupportDepth,
  DEBIAN_SUPPORT_DEPTH_BASELINE_PATH,
  DEBIAN_SUPPORT_DEPTH_CASES_PATH,
  DEBIAN_SUPPORT_DEPTH_RECORDING_PATH,
  debianSupportDepthCoverageReport,
  debianSupportDepthImporter,
  readDebianSupportDepthBaseline,
  type DebianSupportDepthCase,
} from "../importers/debian-support-depth.js";
import { diffDrafts } from "../importers/diff.js";
import { readRecording, replayContext } from "../importers/recording.js";
import { execute } from "../importers/run.js";
import {
  DEBIAN_SUPPORT_DEPTH_SELECTION_PATH,
  readDebianSupportDepthSelection,
} from "../importers/selection/debian-support-depth.js";

export const DEBIAN_SUPPORT_DEPTH_COVERAGE = "metrics/coverage/debian-support-depth.json";

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { out: { type: "string" } } });
  const selection = await readDebianSupportDepthSelection(DEBIAN_SUPPORT_DEPTH_SELECTION_PATH);
  const [baseline, registryText, casesText] = await Promise.all([
    readDebianSupportDepthBaseline(DEBIAN_SUPPORT_DEPTH_BASELINE_PATH, selection),
    readFile("tests/importers/recordings/debian-support-depth/registry.json", "utf8"),
    readFile(DEBIAN_SUPPORT_DEPTH_CASES_PATH, "utf8"),
  ]);
  const registry = validateRegistryV2(registryText);
  const cases = (JSON.parse(casesText) as { cases: DebianSupportDepthCase[] }).cases;
  const recording = await readRecording(DEBIAN_SUPPORT_DEPTH_RECORDING_PATH);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    if (!response?.body) throw new Error(`The recording has no response for ${input.url}.`);
    if (createHash("sha256").update(response.body).digest("hex") !== input.sha256)
      throw new Error(`The recorded response for ${input.url} does not match the frozen input digest.`);
  }
  const context = replayContext(recording);
  const analysis = await analyzeDebianSupportDepth(selection, context);
  const unused = context.unused();
  if (unused.length)
    throw new Error(
      `The recording has responses the importer no longer reads: ${unused.map(({ url }) => url).join(", ")}`,
    );
  const importer = debianSupportDepthImporter(selection);
  const first = await execute(importer, { replay: DEBIAN_SUPPORT_DEPTH_RECORDING_PATH });
  const second = await execute(importer, { replay: DEBIAN_SUPPORT_DEPTH_RECORDING_PATH });
  const diff = diffDrafts(second, registry);
  const replayIdentical = JSON.stringify(first) === JSON.stringify(second);
  const report = debianSupportDepthCoverageReport({
    selection,
    baseline,
    analysis,
    registry,
    cases,
    measuredAt: selection.capturedAt,
    replayIdentical,
    secondReplayNoChanges:
      replayIdentical &&
      diff.added.length === 0 &&
      diff.changed.length === 0 &&
      diff.removed.length === 0 &&
      (diff.supportContext?.added.length ?? 0) === 0 &&
      (diff.supportContext?.changed.length ?? 0) === 0,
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
