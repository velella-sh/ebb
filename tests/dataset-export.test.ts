import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { buildDataBundle, serializeDataBundle, sha256Hex } from "../src/data-bundle.js";
import { exportDataset, main, rebuildAggregates } from "../tools/release/dataset-export.js";

const bundle = await buildDataBundle({ createdAt: "2026-12-02T10:00:00Z", minimumEbbVersion: "0.2.1" });
const bundleText = serializeDataBundle(bundle);
const predictionsText = await readFile("registry/tables/predictions.json", "utf8");

test("deterministic CSV and JSONL contain one row for every registry rule", async () => {
  const files = exportDataset(bundleText, predictionsText);
  const reverseManifest = { ...bundle.manifest, files: [...bundle.manifest.files].reverse() };
  const reordered = exportDataset(serializeDataBundle({ ...bundle, manifest: reverseManifest }), predictionsText);
  const manifest = JSON.parse(files["dataset-manifest.json"]!);
  assert.equal(manifest.bundle.sha256, sha256Hex(bundleText));
  assert.equal(manifest.predictions.sha256, sha256Hex(predictionsText));
  assert.deepEqual({ ...files, "dataset-manifest.json": "" }, { ...reordered, "dataset-manifest.json": "" });
  assert.deepEqual(files, exportDataset(bundleText, predictionsText));

  const registries = (await readdir("registry")).filter((name) => name.endsWith(".json"));
  const expected = (
    await Promise.all(registries.map(async (name) => JSON.parse(await readFile(join("registry", name), "utf8"))))
  ).flatMap((registry) => registry.rules ?? []);
  const rows = files["rules.jsonl"]!.trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(rows.length, expected.length);
  assert.deepEqual(new Set(rows.map(({ id }) => id)), new Set(expected.map(({ id }) => id)));
  assert.ok(
    rows.every(({ dataVersion, sourcesJson }) => dataVersion === "2026.12.02" && JSON.parse(sourcesJson).length),
  );
  const csvRecords = files["rules.csv"]!.trimEnd().match(
    /^(?:"(?:[^"]|"")*"|[^,"\r\n]*)(?:,(?:"(?:[^"]|"")*"|[^,"\r\n]*))*$/gm,
  );
  assert.equal(csvRecords?.length, expected.length + 1);
  assert.doesNotMatch(files["rules.csv"]!.split("\n", 1)[0]!, /predictedDate|predictionConfidence/);

  const predictions = files["predictions.jsonl"]!.trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(predictions.length, JSON.parse(predictionsText).predictions.length);
  assert.ok(
    predictions.every(
      ({ dataVersion, predictedDate, predictionConfidence }) =>
        dataVersion === "2026.12.02" && predictedDate && predictionConfidence,
    ),
  );
  assert.throws(
    () => exportDataset(bundleText.replace('"ecosystem":"android"', '"ecosystem":"altered"')),
    /does not match/,
  );
});

test("snapshot aggregates replay byte for byte from the rules JSONL CLI and deduplicate PURLs per bucket", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-dataset-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const files = exportDataset(bundleText);
  const rules = files["rules.jsonl"]!;
  const input = join(dir, "rules.jsonl");
  await writeFile(input, rules);
  await main(["rebuild", "--rules", input, "--out", join(dir, "replay")]);
  for (const name of ["counts-by-ecosystem.csv", "counts-by-event.csv", "counts-by-month.csv"]) {
    assert.equal(await readFile(join(dir, "replay", name), "utf8"), files[name]);
  }

  const row = { dataVersion: "2026.12.02", ecosystem: "npm", event: "deprecated", purl: "pkg:npm/example" };
  const fixture = [
    { ...row, deadline: "2027-01-02" },
    { ...row, deadline: "2027-01-03" },
    { ...row, purl: "pkg:npm/other", deadline: null },
  ]
    .map((value) => JSON.stringify(value))
    .join("\n");
  const counts = rebuildAggregates(fixture);
  assert.equal(counts["counts-by-ecosystem.csv"], "dataVersion,ecosystem,rules,components\n2026.12.02,npm,3,2\n");
  assert.equal(counts["counts-by-event.csv"], "dataVersion,event,rules,components\n2026.12.02,deprecated,3,2\n");
  assert.equal(
    counts["counts-by-month.csv"],
    "dataVersion,month,rules,components\n2026.12.02,2027-01,2,1\n2026.12.02,undated,1,1\n",
  );
  assert.throws(() => rebuildAggregates(fixture.replace("2026.12.02", "2026.12.03")), /mix data versions/);
});

test("dataset CLI writes a snapshot and rejects contradictory inputs", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-export-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "bundle.json");
  await writeFile(path, bundleText);
  const args = ["snapshot", "--bundle", path, "--out", dir];
  await main(args);
  assert.equal(await readFile(join(dir, "rules.jsonl"), "utf8"), exportDataset(bundleText)["rules.jsonl"]);
  await assert.rejects(main([...args, "--rules", "rules.jsonl"]), /Use snapshot/);
});
