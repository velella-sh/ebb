import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { check } from "../../src/index.js";
import type { RegistryV2 } from "../../src/registry.js";
import type { SupportContext } from "../../src/support-context.js";
import {
  BASELINE_PATH,
  claimsFor,
  collect,
  COVERAGE_PATH,
  indexExcerpt,
  indexText,
  mergeClaims,
  RECORDING_PATH,
  REGISTRY_PATH,
  SELECTION_PATH,
  selectionDigest,
  type AlpineSelection,
} from "../../tools/importers/alpine-branches.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const selection = await json<AlpineSelection>(SELECTION_PATH);
const recording = await readRecording(RECORDING_PATH);
const registry = await json<RegistryV2>(REGISTRY_PATH);

function distribution(name: string, version: string, context: SupportContext, asOf = "2026-12-22") {
  const result = check(`pkg:apk/alpine/${name}`, version, {
    context: { distribution: "alpine", repository: "main", architecture: "x86_64", ...context },
    asOf,
  });
  return result.supportContext!.layers.find((layer) => layer.layer === "distribution")!;
}

/** One tar member without the end-of-archive blocks, as apk writes its signature segment. */
function member(name: string, content: string) {
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write(Buffer.byteLength(content).toString(8).padStart(11, "0"), 124);
  const body = Buffer.alloc(Math.ceil(Buffer.byteLength(content) / 512) * 512);
  body.write(content);
  return Buffer.concat([header, body]);
}

describe("Alpine branches", () => {
  it("freezes the cohort, inputs and denominator", async () => {
    assert.equal(selection.digest, selectionDigest(selection));
    assert.equal(selection.inputs.length, recording.responses.length);
    for (const input of selection.inputs) {
      const body = recording.responses.find(({ url }) => url === input.url)!.body!;
      assert.equal(createHash("sha256").update(body).digest("hex"), input.sha256);
    }
    const baseline = await json<{ eligibleKeys: string[] }>(BASELINE_PATH);
    const { facts, unresolved } = await collect(replayContext(recording), selection);
    assert.deepEqual(baseline.eligibleKeys, [...facts, ...unresolved].map(({ key }) => key).sort());
    const coverage = await json<{ coverage: { numerator: number; denominator: number; growth: number } }>(
      COVERAGE_PATH,
    );
    assert.equal(coverage.coverage.denominator, baseline.eligibleKeys.length);
    assert.equal(coverage.coverage.numerator, facts.length);
    assert.ok(coverage.coverage.growth > 0);
  });

  it("replays to the checked-in claims twice", async () => {
    const first = await collect(replayContext(recording), selection);
    assert.deepEqual(await collect(replayContext(recording), selection), first);
    assert.deepEqual(mergeClaims(registry, first.claims), registry);
  });

  it("answers one name per branch", () => {
    const version = "1.28.3-r12";
    assert.equal(distribution("nginx", version, { release: "3.22" }).status, "supported");
    assert.deepEqual(distribution("nginx", version, { release: "3.23" }).claims, [
      "distro.alpine.nginx.3.23-main-x86_64-supported",
    ]);
    assert.equal(distribution("nginx", version, { release: "3.24" }).status, "unknown");
    assert.equal(distribution("nginx", "1.26.3-r6", { release: "3.21" }).status, "end-of-life");
  });

  it("keeps a repository move scoped", () => {
    const before = { release: "3.24" };
    const after = { release: "3.25", repository: "community" };
    assert.equal(distribution("postgresql17", "17.12-r0", before).status, "supported");
    assert.equal(distribution("postgresql17", "17.12-r1", after).status, "supported");
    assert.equal(distribution("postgresql17", "17.12-r1", { release: "3.25" }).status, "unknown");
    assert.equal(distribution("postgresql17", "17.12-r0", { ...before, repository: "community" }).status, "unknown");
  });

  it("cuts over on the published date and leaves unsupported scopes unknown", () => {
    const community = { release: "3.21", repository: "community" };
    assert.equal(distribution("redis", "7.2.11-r0", community, "2025-04-30").status, "supported");
    assert.equal(distribution("redis", "7.2.11-r0", community, "2025-05-01").status, "unsupported");
    assert.equal(distribution("nginx", "1.28.3-r12", { release: "3.22" }, "2027-05-01").status, "unknown");
    assert.equal(distribution("nginx", "1.28.3-r12", { release: "3.22", repository: "testing" }).status, "unknown");
    assert.equal(distribution("nginx", "1.30.9-r1", { release: "edge" }).status, "unknown");
    assert.ok(!registry.supportContext!.claims.some(({ scope }) => scope?.release === "edge"));
  });

  it("revises one branch without touching the others and keeps earlier builds", () => {
    const membership = {
      name: "nginx",
      branch: "3.22",
      repository: "main" as const,
      architecture: "x86_64",
      version: "1.28.3-r13",
      url: "https://dl-cdn.alpinelinux.org/alpine/v3.22/main/x86_64/APKINDEX.tar.gz",
    };
    const window = { branch: "3.22", repository: "main" as const, start: "2025-05-30", end: "2027-05-01" };
    const merged = mergeClaims(registry, claimsFor(membership, window, "2026-12-29"));
    const before = new Map(registry.supportContext!.claims.map((claim) => [claim.id, claim]));
    const changed = merged.supportContext!.claims.filter((claim) => claim.vers !== before.get(claim.id)?.vers);
    assert.deepEqual(
      changed.map(({ id, vers }) => [id, vers]),
      [["distro.alpine.nginx.3.22-main-x86_64-supported", "vers:apk/1.28.3-r12|1.28.3-r13"]],
    );
    assert.equal(merged.supportContext!.claims.length, before.size);
  });

  it("reads selected packages from the archive and rejects a partial one", () => {
    const index = "P:nginx\nV:1.0-r0\nA:x86_64\nT:server\no:nginx\n\nP:other\nV:2.0-r0\n";
    const archive = Buffer.concat([
      gzipSync(member(".SIGN.RSA.key", "signature")),
      gzipSync(member("APKINDEX", index)),
    ]);
    assert.equal(indexText(archive), index);
    assert.match(
      indexExcerpt(archive, ["nginx"]),
      /^index-sha256:[0-9a-f]{64}\n\nP:nginx\nV:1\.0-r0\nA:x86_64\no:nginx\n$/u,
    );
    assert.throws(() => indexText(archive.subarray(0, archive.length - 20)));
  });
});
