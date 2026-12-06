import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cutoffPlan, planRelease, readAssetChecksums } from "../../tools/scorecard/release-signatures.js";

const snapshots = JSON.parse(readFileSync("tests/scorecard/fixtures/december-2026-releases.json", "utf8")) as {
  tag: string;
  assets: string[];
}[];

function release(tag: string) {
  const listing = snapshots.find((entry) => entry.tag === tag);
  assert.ok(listing);
  return listing.assets;
}

test("recorded data and software release assets have expected signatures", () => {
  const data = planRelease("data-v2026.12.04", release("data-v2026.12.04"));
  assert.deepEqual(data, {
    kind: "data",
    assets: ["DATASET-SHA256SUMS", "ebb-data-2026.12.04.json", "release-log.jsonl"],
    missing: [],
  });
  const software = planRelease("v0.2.1", release("v0.2.1"));
  assert.deepEqual(software.missing, []);
  assert.ok(software.assets.includes("velella-ebb-0.2.1.tgz"));
  assert.ok(!software.assets.includes("ebb-conformance-0.2.1.tar.gz"));
  assert.ok(planRelease("v0.2.2", []).missing.includes("ebb-conformance-0.2.2.tar.gz"));
  assert.ok(planRelease("v0.2.2-rc.1+build.2", []).assets.includes("velella-ebb-0.2.2-rc.1+build.2.tgz"));
  assert.ok(planRelease("v0.2.0", []).missing.includes("velella-ebb-0.2.0.tgz"));
  const orphan = planRelease("v0.2.1", [...release("v0.2.1"), "extra.json.sigstore.json"]);
  assert.deepEqual(orphan.missing, ["extra.json"]);
});

test("the recorded cutoff release is missing three signatures", () => {
  const tag = "cutoff-2026-12-04";
  const listing = release(tag);
  const before = planRelease(tag, listing);
  assert.equal(before.assets.length, 3);
  assert.equal(before.missing.length, 3);
  assert.ok(before.missing.includes("SHA256SUMS.sigstore.json"));
  assert.deepEqual(planRelease(tag, [...listing, ...before.missing]).missing, []);
  assert.throws(() => planRelease(tag, [...listing, "../escape"]), /invalid asset name/);
});

test("strict checksum rows reject path components and duplicates", () => {
  const row = `${"a".repeat(64)}  fixture.json`;
  assert.deepEqual([...readAssetChecksums(row)], [["fixture.json", "a".repeat(64)]]);
  assert.throws(() => readAssetChecksums(`${row}\n${row}`), /invalid or repeated/);
  assert.throws(() => readAssetChecksums(row.replace("fixture", "../fixture")), /invalid or repeated/);
});

const original = JSON.parse(
  readFileSync("tests/scorecard/fixtures/december-2026-cutoff-assets.json", "utf8"),
) as Parameters<typeof cutoffPlan>[0];

test("legacy cutoff signing appends only the three pinned originals and then has nothing to append", () => {
  const plan = cutoffPlan(original);
  assert.equal(plan.pending.length, 3);
  assert.deepEqual(plan.signed, []);
  const bundles = plan.pending.map((name, index) => ({
    id: index + 10,
    name: `${name}.sigstore.json`,
    digest: `sha256:${"a".repeat(64)}`,
  }));
  assert.deepEqual(cutoffPlan({ ...original, assets: [...original.assets, ...bundles] }), {
    signed: plan.pending,
    pending: [],
  });
  assert.throws(() => cutoffPlan({ ...original, id: original.id + 1 }), /identity changed/);
  const replaced = original.assets.map((asset) => ({ ...asset, id: asset.id + 1 }));
  assert.throws(() => cutoffPlan({ ...original, assets: replaced }), /metadata changed/);
  const tampered = original.assets.map((asset) => ({ ...asset, digest: `sha256:${"0".repeat(64)}` }));
  assert.throws(() => cutoffPlan({ ...original, assets: tampered }), /metadata changed/);
  assert.throws(() => cutoffPlan({ ...original, assets: [...original.assets, ...bundles, ...bundles] }), /repeated/);
  assert.throws(
    () =>
      cutoffPlan({ ...original, assets: [...original.assets, ...bundles.map((asset) => ({ ...asset, digest: "" }))] }),
    /Missing GitHub digest/,
  );
});
