import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { check, checkAll, createEbb } from "../src/index.js";
import { EbbError } from "../src/errors.js";
import { getDataLoader, setDataLoader } from "../src/data/load.js";
import type { DataLoader } from "../src/data/loader.js";

const purl = "pkg:deb/ubuntu/openssl";
const version = "3.0.2-0ubuntu1.18";
const asOf = "2026-12-22";
const baseContext = {
  distribution: "ubuntu",
  release: "22.04",
  stream: "server",
  repository: "ubuntu-security",
  architecture: "amd64",
  build: "3.0.2-0ubuntu1.18",
  provider: "ubuntu-pro",
  plan: "esm-infra",
};

function statuses(context: Record<string, string>, date = asOf) {
  const result = check(purl, version, { asOf: date, context });
  assert.ok(result.supportContext);
  return Object.fromEntries(result.supportContext.layers.map((layer) => [layer.layer, layer.status]));
}

test("scope identities normalize qualifiers and reject contradictory inputs", () => {
  const result = check(`${purl}?distribution=Ubuntu&release=22.04`, version, {
    asOf,
    context: { distribution: " ubuntu ", release: "22.04" },
  });
  assert.ok(result.supportContext);
  assert.equal(result.supportContext.query.context.distribution, "ubuntu");
  assert.equal(result.supportContext.query.context.release, "22.04");
  assert.equal(result.supportContext.query.context.entitlement, "unknown");
  assert.throws(
    () =>
      check(`${purl}?distribution=ubuntu`, version, {
        asOf,
        context: { distribution: "debian" },
      }),
    (error: unknown) => error instanceof EbbError && error.code === "invalid-purl" && /conflict/iu.test(error.message),
  );
  assert.throws(
    () => check(purl, version, { asOf, context: { entitlement: "paid" as never } }),
    (error: unknown) => error instanceof EbbError && error.code === "invalid-purl",
  );
  assert.equal(statuses({ distribution: "ubuntu" }).distribution, "unknown");
  assert.equal(check(purl, version).supportContext, undefined);
  const versionless = check(purl, undefined, { context: baseContext });
  assert.equal(versionless.version, null);
  assert.equal("supportContext" in versionless, false);
  const purlVersioned = check(`${purl}@${version}?distribution=ubuntu&release=22.04`, undefined, {
    asOf,
    context: { distribution: "ubuntu", release: "22.04" },
  });
  assert.equal(purlVersioned.version, version);
});

test("upstream and downstream claims stay independent and vendor coverage binds to the exact build", () => {
  const result = check(purl, version, { asOf, context: { ...baseContext, entitlement: "active" } });
  assert.ok(result.supportContext);
  const layers = Object.fromEntries(result.supportContext.layers.map((layer) => [layer.layer, layer]));
  assert.equal(layers.upstream?.status, "end-of-life");
  assert.equal(layers.distribution?.status, "supported");
  assert.equal(layers["managed-service"]?.status, "supported");
  assert.equal(layers.commercial?.status, "unknown");
  assert.ok(layers.upstream?.sources.length && layers.distribution?.sources.length);
  const wrongBuild = statuses({ ...baseContext, build: "3.0.2-0ubuntu1.10", entitlement: "active" });
  assert.equal(wrongBuild.upstream, "end-of-life");
  assert.equal(wrongBuild.distribution, "supported");
  assert.equal(wrongBuild["managed-service"], "unknown");
  const noBuild = statuses({ ...baseContext, build: undefined as never, entitlement: "active" });
  assert.equal(noBuild["managed-service"], "unknown");
  const legacy = check(purl, version, {
    asOf,
    context: { ...baseContext, plan: "esm-legacy", entitlement: "active" },
  });
  assert.ok(legacy.supportContext);
  assert.equal(legacy.supportContext.layers.find((layer) => layer.layer === "commercial")?.status, "supported");
});

test("downstream fixes attach to the exact build and advisory without inheriting upstream support", () => {
  const matching = check(purl, version, { asOf, context: { ...baseContext, entitlement: "active" } });
  assert.ok(matching.supportContext);
  const distribution = matching.supportContext.layers.find((layer) => layer.layer === "distribution");
  assert.equal(distribution?.fixes?.length, 1);
  assert.equal(distribution?.fixes?.[0]?.advisory.id, "USN-6986-1");
  assert.equal(distribution?.fixes?.[0]?.build, version);
  const otherBuild = check(purl, version, {
    asOf,
    context: { ...baseContext, build: "3.0.2-0ubuntu1.10", entitlement: "active" },
  });
  assert.ok(otherBuild.supportContext);
  assert.equal(otherBuild.supportContext.layers.find((layer) => layer.layer === "distribution")?.fixes?.length ?? 0, 0);
  const upstreamExpired = statuses(baseContext, "2026-12-22");
  const upstreamEarlier = statuses(baseContext, "2023-09-01");
  assert.equal(upstreamExpired.upstream, "end-of-life");
  assert.equal(upstreamEarlier.upstream, "supported");
  assert.equal(upstreamExpired.distribution, "supported");
});

test("entitlements evaluate active, inactive and unknown independently and isolate contexts", () => {
  const active = check(purl, version, { asOf, context: { ...baseContext, entitlement: "active" } });
  const inactive = check(purl, version, { asOf, context: { ...baseContext, entitlement: "inactive" } });
  const unknown = check(purl, version, { asOf, context: baseContext });
  assert.ok(active.supportContext && inactive.supportContext && unknown.supportContext);
  assert.notEqual(active.supportContext.query.context.entitlement, inactive.supportContext.query.context.entitlement);
  assert.equal(active.supportContext.layers.find((l) => l.layer === "managed-service")?.status, "supported");
  assert.equal(inactive.supportContext.layers.find((l) => l.layer === "managed-service")?.status, "not-covered");
  assert.equal(unknown.supportContext.layers.find((l) => l.layer === "managed-service")?.status, "unknown");
  assert.notEqual(unknown.supportContext.layers.find((l) => l.layer === "managed-service")?.status, "supported");
  const batch = checkAll([{ purl, version }], { asOf, context: { ...baseContext, entitlement: "active" } });
  const entry = batch.results[0];
  assert.ok(entry && "supportContext" in entry && entry.supportContext);
  assert.equal(entry.supportContext.layers.find((l) => l.layer === "managed-service")?.status, "supported");
  const instance = createEbb({ ecosystems: ["distro"] });
  const scoped = instance.check(purl, version, { asOf, context: { ...baseContext, entitlement: "inactive" } });
  assert.ok(scoped.supportContext);
  assert.equal(scoped.supportContext.snapshot.source, "instance");
  assert.equal(scoped.supportContext.layers.find((l) => l.layer === "managed-service")?.status, "not-covered");
});

test("cache keys include normalized context and snapshot identity", () => {
  const original = getDataLoader();
  const distro = JSON.parse(readFileSync("registry/distro.json", "utf8")) as {
    supportContext: { claims: Array<{ id: string; layer: string; status: string }> };
  };
  const distribution = distro.supportContext.claims.find((claim) => claim.layer === "distribution");
  assert.ok(distribution);
  distribution.status = "unsupported";
  try {
    const custom = {
      read: (path: string) => original.read(path),
      readSync: (path: string) => (path.includes("distro.json") ? distro : original.readSync?.(path)),
      info: { source: "fixture", version: "test-2", contentDigest: "digest-b" },
    } as DataLoader;
    setDataLoader(custom);
    const switched = check(purl, version, { asOf, context: { ...baseContext, entitlement: "active" } });
    assert.ok(switched.supportContext);
    assert.equal(switched.supportContext.snapshot.source, "fixture");
    assert.equal(switched.supportContext.snapshot.contentDigest, "digest-b");
    assert.equal(switched.supportContext.layers.find((layer) => layer.layer === "distribution")?.status, "unsupported");
    const second = check(purl, version, { asOf, context: { ...baseContext, entitlement: "inactive" } });
    assert.ok(second.supportContext);
    assert.equal(second.supportContext.layers.find((l) => l.layer === "managed-service")?.status, "not-covered");
  } finally {
    setDataLoader(original);
  }
  const restored = check(purl, version, { asOf, context: baseContext });
  assert.ok(restored.supportContext);
  assert.equal(restored.supportContext.layers.find((layer) => layer.layer === "distribution")?.status, "supported");
  assert.equal(restored.supportContext.snapshot.source, "bundled");
});

test("PURL qualifiers that are not support context are ignored", () => {
  for (const qualifier of ["entitlement=paid", "release=%20"]) {
    assert.equal(check(`${purl}?${qualifier}`, version, { asOf }).supportContext, undefined);
  }
  const active = check(`${purl}?entitlement=Active`, version, { asOf });
  assert.equal(active.supportContext?.query.context.entitlement, "active");
});

test("editing a returned report does not change later answers", () => {
  const options = { asOf, context: baseContext };
  const expected = structuredClone(check(purl, version, options).supportContext);
  for (let call = 0; call < 2; call += 1) {
    const report = check(purl, version, options).supportContext;
    assert.deepEqual(report, expected);
    report!.layers.length = 0;
  }
});
