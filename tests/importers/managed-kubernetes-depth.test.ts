import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import { type RegistryV2, validateRegistryV2 } from "../../src/registry.js";
import { type NormalizedSupportContext, resolveSupportContext } from "../../src/support-context.js";
import {
  BASELINE_PATH,
  claimsFor,
  collect,
  COVERAGE_PATH,
  coverageReport,
  kubernetesCalendars,
  type ManagedDepthSelection,
  mergeClaims,
  RECORDING_PATH,
  REGISTRY_PATH,
  SELECTION_PATH,
  selectionDigest,
} from "../../tools/importers/managed-kubernetes-depth.js";
import { readRecording } from "../../tools/importers/recording.js";

const json = async <T>(path: string) => JSON.parse(await readFile(resolve(path), "utf8")) as T;
const calendar = async (vendor: string) => (await kubernetesCalendars()).find((item) => item.vendor === vendor)!;

const gke = async (regular: string) => {
  const found = await calendar("google");
  const header = `<tr>${found.tables[0]!.headers.map((cell) => `<th>${cell}</th>`).join("")}</tr>`;
  const cells = ["1.36", "2026-04-28", "2026-06-19", "2026-06-09", regular, "2026-10-27", "<i>2027-02</i>"];
  cells.push("2026-06-09", "<i>2027-Q4</i>", "2027-08-09", "2028-06-09");
  const row = `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
  return claimsFor(found, `<table>${header}<tr></tr>${row}</table>`, "2026-12-23").claims;
};

const layer = (claims: RegistryV2["supportContext"], purl: string, version: string, asOf: string, context = {}) =>
  resolveSupportContext({
    purl,
    version,
    normalizedVersion: version,
    asOf,
    context: { entitlement: "unknown", ...context } as NormalizedSupportContext,
    snapshot: { source: "test", version: null, contentDigest: null },
    snapshotKey: `${purl}${asOf}${JSON.stringify(context)}${claims!.claims.length}`,
    claims: claims!.claims,
  }).layers.find((item) => item.layer === "managed-service")!;

test("GKE channels diverge, estimates keep their precision and a revised channel keeps its history", async () => {
  const empty = { rules: [] } as unknown as RegistryV2;
  const first = mergeClaims(empty, await gke("<i>2026-12-09</i>"), "2026-12-23");
  const second = mergeClaims(first, await gke("2027-01-12"), "2027-01-20");
  const byId = (registry: RegistryV2, scope: string) =>
    registry.supportContext!.claims.find(({ id }) => id.endsWith(`1.36.${scope}`))!;
  assert.match(byId(first, "regular").conditions![0]!, /auto-upgrade 2026-12-09 \(estimated\)/);
  assert.match(byId(first, "stable").conditions![0]!, /auto-upgrade 2027-02 \(estimated\)/);
  assert.deepEqual(byId(second, "rapid"), byId(first, "rapid"));
  assert.match(byId(second, "regular").conditions!.at(-1)!, /^Revised 2027-01-20\. .*2026-12-09 \(estimated\)/);
  assert.equal(mergeClaims(second, await gke("2027-01-12"), "2027-02-01").supportContext!.claims.length, 5);
  assert.deepEqual(mergeClaims(second, [], "2027-02-01"), second);
});

test("a page without its calendar table promotes nothing", async () => {
  const found = await calendar("azure");
  assert.throws(() => claimsFor(found, "<table></table>", "2026-12-23"), /table is missing/);
});

test("EKS extended and AKS LTS apply only when the plan is named", async () => {
  const data = (await json<RegistryV2>(REGISTRY_PATH)).supportContext;
  const eks = (context = {}) => layer(data, "pkg:generic/amazon-eks", "1.34.0", "2027-01-01", context).status;
  assert.equal(eks(), "unknown");
  assert.equal(eks({ plan: "extended" }), "supported");
  const aks = (context = {}) => layer(data, "pkg:generic/azure-aks", "1.34.0", "2026-12-23", context).status;
  assert.equal(aks(), "unknown");
  assert.equal(aks({ plan: "extended" }), "unknown");
  assert.equal(aks({ plan: "lts" }), "supported");
});

test("the recording replays to the checked-in registry and coverage without changes", async () => {
  const selection = await json<ManagedDepthSelection>(SELECTION_PATH);
  assert.equal(selection.digest, selectionDigest(selection));
  const current = validateRegistryV2(await json(REGISTRY_PATH));
  const result = await collect(await readRecording(resolve(RECORDING_PATH)), selection);
  assert.deepEqual(mergeClaims(current, result.claims, "replay"), current);
  const baseline = await json<{ eligibleKeys: string[]; coveredKeys: string[] }>(BASELINE_PATH);
  const report = coverageReport(selection, result, current, baseline, true) as unknown as Record<string, unknown>;
  const recorded = await json<Record<string, unknown>>(COVERAGE_PATH);
  assert.deepEqual(report.coverage, recorded.coverage);
  assert.deepEqual(report.uniqueVerifiedFacts, recorded.uniqueVerifiedFacts);

  // A vendor lists new minors and drops old ones, so the page keys need not equal the frozen cohort.
  const added = "pkg:generic/google-gke@9.99#rapid";
  const moved = { ...result, keys: [...result.keys.slice(1), added] };
  const next = coverageReport(selection, moved, current, baseline, true) as unknown as typeof report;
  assert.deepEqual(next.coverage, recorded.coverage);
  assert.ok((next.unresolved as { key: string }[]).some(({ key }) => key === added));
});
