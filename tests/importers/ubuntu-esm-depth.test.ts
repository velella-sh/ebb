import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { check } from "../../src/index.js";
import type { RegistryV2 } from "../../src/registry.js";
import type { SupportContext } from "../../src/support-context.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import {
  claimsFor,
  collect,
  COVERAGE_PATH,
  BASELINE_PATH,
  mergeClaims,
  RECORDING_PATH,
  REGISTRY_PATH,
  SELECTION_PATH,
  selectionDigest,
  type UbuntuEsmSelection,
} from "../../tools/importers/ubuntu-esm-depth.js";

const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const selection = await json<UbuntuEsmSelection>(SELECTION_PATH);
const recording = await readRecording(RECORDING_PATH);
const term = {
  series: "jammy",
  line: "22.04",
  release: "2022-04-21",
  standard: "2027-06-01",
  esm: "2032-04-21",
  legacy: "2037-04-30",
};

function layers(name: string, version: string, context: SupportContext, asOf = "2026-12-22") {
  const result = check(`pkg:deb/ubuntu/${name}`, version, {
    context: { distribution: "ubuntu", provider: "ubuntu-pro", ...context },
    asOf,
  });
  return Object.fromEntries(result.supportContext!.layers.map((layer) => [layer.layer, layer]));
}

describe("Ubuntu ESM depth", () => {
  it("freezes the cohort, inputs and denominator", async () => {
    assert.equal(selection.digest, selectionDigest(selection));
    for (const input of selection.inputs) {
      const body = recording.responses.find(({ url }) => url === input.url)!.body!;
      assert.equal(createHash("sha256").update(body).digest("hex"), input.sha256);
    }
    const baseline = await json<{ eligibleKeys: string[] }>(BASELINE_PATH);
    assert.deepEqual(
      baseline.eligibleKeys,
      selection.packages.flatMap((name) => selection.series.map((series) => `pkg:deb/ubuntu/${name}@${series}`)),
    );
    const coverage = await json<{ coverage: { denominator: number; growth: number } }>(COVERAGE_PATH);
    assert.equal(coverage.coverage.denominator, baseline.eligibleKeys.length);
    assert.ok(coverage.coverage.growth > 0);
  });

  it("replays to the checked-in claims twice", async () => {
    const first = await collect(replayContext(recording), selection);
    assert.deepEqual(await collect(replayContext(recording), selection), first);
    const registry = await json<RegistryV2>(REGISTRY_PATH);
    assert.deepEqual(mergeClaims(registry, first.claims, selection.packages), registry);
  });

  it("leaves a build published in two components unclaimed", () => {
    const observation = {
      name: "example",
      series: "jammy",
      url: "https://api.launchpad.net/1.0/ubuntu/+archive/primary",
      versions: new Map([
        ["1.0", new Set(["main", "universe"])],
        ["1.1", new Set(["main"])],
      ]),
    };
    const claims = claimsFor(observation, term, "2026-12-22");
    assert.equal(claims.length, 3);
    assert.ok(claims.every(({ vers }) => vers === "vers:deb/1.1"));
  });

  it("follows a package that moves from Main to Universe", () => {
    const jammy = layers("pcre3", "2:8.39-13ubuntu0.22.04.1", { release: "22.04" });
    assert.equal(jammy.distribution!.status, "supported");
    const noble = layers("pcre3", "2:8.39-15build1", { release: "24.04" });
    assert.equal(noble.distribution!.status, "unsupported");
    assert.deepEqual(noble["managed-service"]!.claims, []);
    assert.equal(noble["managed-service"]!.status, "unknown");
  });

  it("activates only the named plan and only with an entitlement", () => {
    const version = "5:6.0.16-1ubuntu1.2";
    const apps = { release: "22.04", plan: "esm-apps" };
    const active = layers("redis", version, { ...apps, entitlement: "active" })["managed-service"]!;
    assert.equal(active.status, "supported");
    assert.deepEqual(active.claims, ["distro.ubuntu.redis.jammy-universe-esm-apps"]);
    assert.equal(
      layers("redis", version, { ...apps, entitlement: "inactive" })["managed-service"]!.status,
      "not-covered",
    );
    assert.equal(layers("redis", version, apps)["managed-service"]!.status, "unknown");
    const infra = layers("redis", version, { release: "22.04", plan: "esm-infra", entitlement: "active" });
    assert.equal(infra["managed-service"]!.status, "unknown");
    const legacy = layers("redis", version, { release: "22.04", plan: "esm-legacy", entitlement: "active" });
    assert.equal(legacy.commercial!.status, "supported");
  });

  it("does not claim another release, an unknown build or an expired term", () => {
    assert.deepEqual(layers("redis", "5:6.0.16-1ubuntu1.2", { release: "24.04" }).distribution!.claims, []);
    assert.deepEqual(layers("redis", "5:6.0.16-1ubuntu99", { release: "22.04" }).distribution!.claims, []);
    const after = layers("pcre3", "2:8.39-13ubuntu0.22.04.1", { release: "22.04" }, "2027-06-02");
    assert.equal(after.distribution!.status, "unknown");
  });
});
