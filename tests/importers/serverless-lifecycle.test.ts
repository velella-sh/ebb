import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import { type RegistryV2, validateRegistryV2 } from "../../src/registry.js";
import { normalizeSupportContext, resolveSupportContext, type SupportContext } from "../../src/support-context.js";
import { assemble } from "../../tools/build/registry-shards.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import {
  azureStages,
  BASELINE_PATH,
  claimsFor,
  collect,
  COVERAGE_PATH,
  coverageReport,
  googleStages,
  mergeClaims,
  RECORDING_PATH,
  REGISTRY_PATH,
  SELECTION_PATH,
  selectionDigest,
  type ServerlessSelection,
  type Stage,
} from "../../tools/importers/serverless-lifecycle.js";

const json = async <T>(path: string) => JSON.parse(await readFile(resolve(path), "utf8")) as T;

const googleRow = (name: string, id: string, generations: string, deprecation: string, decommission: string) =>
  [name, generations, id, "stack", "image", deprecation, decommission].map((cell) => `<td>${cell}</td>`).join("");

const googlePage = (first: string, joined = "") =>
  `<table><tr>${"<th>h</th>".repeat(7)}</tr><tr>${first}${joined}</tr>${[
    "python",
    "go",
    "java",
    "ruby",
    "php",
    "dotnet",
  ]
    .map((family) => `<tr>${googleRow(family, `${family}1`, "Run functions", "2028-01-01", "2028-07-01")}</tr>`)
    .join("")}</table>`;

const azurePage = (python = "October 31, 2027") =>
  `<h2 id="languages-by-runtime-version">x</h2>${["csharp", "java", "javascript", "powershell", "python", "go"]
    .map((language) => {
      const [name, end] =
        language === "csharp"
          ? [".NET 8", "November 10, 2027"]
          : language === "python"
            ? ["Python 3.13", python]
            : ["Java 21", "September 2028"];
      return `<div data-pivot="programming-language-${language}"><table><tr><th>v</th></tr><tr><td>${name}</td><td>GA</td><td>${end}</td></tr></table></div>`;
    })
    .join("")}<p>Support for the in-process model ended on November 10, 2026.</p><h2 id="managed-linux-images">y</h2>`;

function layer(stages: Stage[], purl: string, version: string, asOf: string, context: SupportContext) {
  const report = resolveSupportContext({
    purl,
    version,
    normalizedVersion: version,
    asOf,
    context: normalizeSupportContext(purl, context).context,
    snapshot: { source: "instance", version: null, contentDigest: null },
    snapshotKey: JSON.stringify(stages),
    claims: stages.flatMap((stage) => claimsFor(stage, "2026-12-22")),
  });
  return report.layers.find((item) => item.layer === "managed-service")!;
}

test("Google deprecation and decommission are separate phases, even on one day", () => {
  const { stages, unresolved } = googleStages(
    googlePage(googleRow("Node.js 20", "nodejs20", "1st gen, Run functions", "2026-04-30", "2026-10-30")),
  );
  const purl = "pkg:generic/google-cloud-functions-runtime/nodejs20";
  const gen1 = { provider: "google-cloud-functions", plan: "1st-gen" };
  const at = (day: string, context: SupportContext = gen1) => layer(stages, purl, "1.0.0", day, context).status;
  assert.equal(at("2026-04-29"), "supported");
  assert.equal(at("2026-04-30"), "unsupported");
  assert.equal(at("2026-10-30"), "end-of-life");
  // No generation, no answer.
  assert.equal(at("2026-10-30", { provider: "google-cloud-functions" }), "unknown");
  assert.deepEqual(unresolved, []);

  const sameDay = googleStages(
    googlePage(googleRow("Node.js 8", "nodejs8", "1st gen", "2026-01-01", "2026-01-01")),
  ).stages;
  assert.deepEqual(
    layer(sameDay, "pkg:generic/google-cloud-functions-runtime/nodejs8", "1.0.0", "2026-01-01", gen1).claims,
    ["decommissioned", "deprecated"].map((phase) => `serverless.google-cloud-functions.nodejs8.1st-gen.${phase}`),
  );
});

test("a month or a missing phase is never turned into a day", () => {
  const { stages, unresolved } = googleStages(
    googlePage(googleRow("Node.js 8", "nodejs8", "1st gen", "2020-06-05", "Feb 2021")),
  );
  const node = stages.find(({ key }) => key === "google:nodejs8:1st-gen")!;
  assert.equal(node.decommissioned, undefined);
  assert.deepEqual(unresolved, [{ key: node.key, reason: 'decommission cell is "Feb 2021".' }]);
});

test("two runtimes published in one table row are both read", () => {
  const row = (id: string) => googleRow(id, id, "1st gen", "2025-01-01", "2025-07-01");
  const keys = googleStages(googlePage(row("nodejs20"), row("nodejs18"))).stages.map(({ key }) => key);
  assert.ok(keys.includes("google:nodejs20:1st-gen") && keys.includes("google:nodejs18:1st-gen"));
});

test("an Azure worker model never inherits the other model's date", () => {
  const { stages, unresolved } = azureStages(azurePage());
  const purl = "pkg:generic/azure-functions-dotnet";
  const at = (stream: string) =>
    layer(stages, purl, "8.0.0", "2026-12-22", { provider: "azure-functions", stream }).status;
  assert.equal(at("in-process"), "unsupported");
  assert.equal(at("isolated"), "supported");
  assert.equal(
    layer(stages, purl, "6.0.0", "2026-12-22", { provider: "azure-functions", stream: "isolated" }).status,
    "unknown",
  );
  assert.equal(layer(stages, purl, "8.0.0", "2026-12-22", { provider: "azure-functions" }).status, "unknown");
  assert.ok(unresolved.some(({ key }) => key === "azure:java21"));
});

test("a partial page keeps the previous snapshot", () => {
  assert.throws(() => googleStages("<table></table>"), /no nodejs/);
  assert.throws(() => azureStages(azurePage().replace("in-process model ended", "")), /no complete language support/);
});

test("a refresh revises listed runtimes and keeps claims of ones the vendor dropped", () => {
  const result = (python: string) => ({ accessedAt: "2026-12-22", ...azureStages(azurePage(python)) });
  const empty = { schemaVersion: "ebb.registry.v2", ecosystem: "serverless", rules: [] } as RegistryV2;
  const first = mergeClaims(empty, result("October 31, 2027"));
  assert.equal(mergeClaims(first, result("October 31, 2027")), first);
  const moved = mergeClaims(first, result("October 31, 2028"));
  assert.equal(moved.supportContext!.claims.length, first.supportContext!.claims.length);
  assert.ok(moved.supportContext!.claims.some(({ effectiveFrom }) => effectiveFrom === "2028-10-31"));
  const dropped = mergeClaims(first, result("April 2030"));
  assert.equal(dropped, first);
});

test("shards keep their own support claims", () => {
  const claim = (id: string) => ({ id });
  const part = (ids: string[]) =>
    JSON.stringify({
      schemaVersion: "ebb.registry.v2",
      ecosystem: "serverless",
      rules: [],
      supportContext: { claims: ids.map(claim) },
    });
  const parts = new Map([
    ["01", part(["a"])],
    ["02", part(["b"])],
  ]);
  assert.deepEqual(
    (JSON.parse(assemble("serverless", parts)) as RegistryV2).supportContext!.claims.map(({ id }) => id),
    ["a", "b"],
  );
});

test("the recording replays to the checked-in registry and coverage without changes", async () => {
  const selection = await json<ServerlessSelection>(SELECTION_PATH);
  assert.equal(selection.digest, selectionDigest(selection));
  const current = validateRegistryV2(await json(REGISTRY_PATH));
  const result = await collect(replayContext(await readRecording(resolve(RECORDING_PATH))));
  assert.equal(mergeClaims(current, result), current);
  const baseline = await json<{ eligibleKeys: string[]; coveredKeys: string[] }>(BASELINE_PATH);
  assert.equal(selection.cursor.limit, baseline.eligibleKeys.length);
  const report = coverageReport(selection, result, baseline, true) as unknown as Record<string, unknown>;
  const recorded = await json<Record<string, unknown>>(COVERAGE_PATH);
  assert.deepEqual(report.coverage, recorded.coverage);
  assert.deepEqual(report.uniqueVerifiedFacts, recorded.uniqueVerifiedFacts);
  assert.ok((recorded.coverage as { growth: number }).growth > 0);
});
