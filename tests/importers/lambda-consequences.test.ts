import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import { evaluateRuleConsequences } from "../../src/consequences.js";
import { type RegistryV2, validateRegistryV2 } from "../../src/registry.js";
import {
  applySchedules,
  BASELINE_PATH,
  collect,
  COVERAGE_PATH,
  coverageReport,
  type LambdaSelection,
  RECORDING_PATH,
  REGISTRY_PATH,
  SELECTION_PATH,
  selectionDigest,
} from "../../tools/importers/lambda-consequences.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const json = async <T>(path: string) => JSON.parse(await readFile(resolve(path), "utf8")) as T;

const table = (rows: string[]) =>
  `<table><tr><th>Name</th><th>Identifier</th><th>Block function update</th><th>Deprecation date</th><th>Block function create</th></tr>${rows
    .map((row) => {
      const [id, deprecation, create, update] = row.split("|");
      return `<tr><td>${id}</td><td><code>${id}</code></td><td>${update}</td><td>${deprecation}</td><td>${create}</td></tr>`;
    })
    .join("")}</table>`;

const pages = (supported: string[], deprecated: string[], now = "2026-12-22"): ImporterContext => ({
  now: new Date(`${now}T00:00:00Z`),
  async fetchText(url) {
    return url.endsWith("lambda-runtimes.html")
      ? `<h2 id="runtimes-supported">S</h2>${table(supported)}`
      : `<h2 id="runtimes-deprecated">D</h2>${table(deprecated)}`;
  },
});

const rule = (id: string) => ({ id: `serverless.aws-lambda.${id}` });
const registry = (...ids: string[]) => ({ rules: ids.map(rule) }) as unknown as RegistryV2;
const supported = ["nodejs22.x|May 30, 2027|Jul 29, 2027|Aug 31, 2027"];
const deprecated = ["python3.10|Oct 31, 2026|Jul 29, 2027|Aug 31, 2027", "dotnet9|Nov 10, 2026|N/A|N/A"];

test("columns are read by header and each boundary holds from its day", async () => {
  const applied = applySchedules(registry("python3.10"), await collect(pages(supported, deprecated)));
  const [python] = applied.registry.rules;
  const status = (asOf: string) =>
    Object.fromEntries(
      evaluateRuleConsequences(python!, asOf)!.operations.map((item) => [item.operation, item.status]),
    );
  assert.deepEqual(status("2026-10-30"), { use: "available", create: "available", update: "available" });
  assert.deepEqual(status("2026-10-31"), { use: "deprecated", create: "available", update: "available" });
  assert.deepEqual(status("2027-07-28"), { use: "deprecated", create: "available", update: "available" });
  assert.deepEqual(status("2027-07-29"), { use: "deprecated", create: "blocked", update: "available" });
  assert.deepEqual(status("2027-08-30"), { use: "deprecated", create: "blocked", update: "available" });
  assert.deepEqual(status("2027-08-31"), { use: "deprecated", create: "blocked", update: "blocked" });
  assert.deepEqual(
    python!.consequences!.map(({ projection }) => projection),
    ["documented", "projected", "projected"],
  );
});

test("an empty cell adds nothing and a repeated, conflicting runtime is not promoted", async () => {
  const result = await collect(pages([...supported, "dotnet9|Nov 10, 2027|N/A|N/A"], deprecated));
  assert.deepEqual(result.conflicts, ["dotnet9"]);
  const only = applySchedules(registry("dotnet9"), await collect(pages(supported, deprecated)));
  assert.deepEqual(
    only.registry.rules[0]!.consequences!.map(({ id }) => id),
    ["deprecation"],
  );
});

test("a postponed update block revises that milestone alone and keeps its history", async () => {
  const first = applySchedules(registry("python3.10"), await collect(pages(supported, deprecated)));
  const postponed = ["python3.10|Oct 31, 2026|Jul 29, 2027|Feb 28, 2028"];
  const second = applySchedules(first.registry, await collect(pages(supported, postponed, "2027-01-05")));
  const [before, after] = [first, second].map((item) => item.registry.rules[0]!.consequences!);
  assert.deepEqual(after!.slice(0, 2), before!.slice(0, 2));
  assert.equal(after![2]!.date, "2028-02-28");
  assert.equal(after![2]!.note, "Revised 2027-01-05: previously 2027-08-31.");
  const emptied = ["python3.10|Oct 31, 2026|Jul 29, 2027|"];
  assert.deepEqual(applySchedules(second.registry, await collect(pages(supported, emptied))).changed, []);
});

test("a page without a complete table keeps the previous snapshot", async () => {
  await assert.rejects(collect(pages(supported, [])), /no complete runtimes-deprecated table/);
});

test("the recording replays to the checked-in registry and coverage without changes", async () => {
  const selection = await json<LambdaSelection>(SELECTION_PATH);
  assert.equal(selection.digest, selectionDigest(selection));
  const current = validateRegistryV2(await json(REGISTRY_PATH));
  const result = await collect(replayContext(await readRecording(resolve(RECORDING_PATH))));
  assert.deepEqual(applySchedules(current, result, selection.skippedScopes).changed, []);
  const baseline = await json<{ eligibleKeys: string[]; coveredKeys: string[] }>(BASELINE_PATH);
  const report = coverageReport(selection, result, current, baseline, true) as unknown as Record<string, unknown>;
  const recorded = await json<Record<string, unknown>>(COVERAGE_PATH);
  assert.deepEqual(report.coverage, recorded.coverage);
  assert.deepEqual(report.uniqueVerifiedFacts, recorded.uniqueVerifiedFacts);
  assert.ok((recorded.coverage as { growth: number }).growth > 0);
});
