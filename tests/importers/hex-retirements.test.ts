import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { check } from "../../src/index.js";
import { registryV2Issues, type RegistryV2 } from "../../src/registry.js";
import { resolveSupportContext } from "../../src/support-context.js";
import {
  BASELINE_PATH,
  collect,
  COVERAGE_PATH,
  packageExcerpt,
  packageUrl,
  RECORDING_PATH,
  reconcile,
  REGISTRY_PATH,
  SELECTION_PATH,
  selectionDigest,
  spliceClaims,
  type HexRelease,
  type HexSelection,
} from "../../tools/importers/hex-retirements.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const selection = await json<HexSelection>(SELECTION_PATH);
const recording = await readRecording(RECORDING_PATH);
const registry = await json<RegistryV2>(REGISTRY_PATH);
const claims = registry.supportContext!.claims;

function upstream(name: string, version: string, asOf?: string) {
  const result = check(`pkg:hex/${name}`, version, { context: {}, ...(asOf ? { asOf } : {}) });
  return result.supportContext!.layers.find(({ layer }) => layer === "upstream")!;
}

const field = (number: number, value: string | number | Buffer): Buffer => {
  const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...varint(Math.floor(n / 128))]);
  if (typeof value === "number") return Buffer.from([...varint(number * 8), ...varint(value)]);
  const bytes = Buffer.from(value);
  return Buffer.concat([Buffer.from([...varint(number * 8 + 2), ...varint(bytes.length)]), bytes]);
};

describe("Hex retirements", () => {
  it("freezes the cohort, inputs and denominator", async () => {
    assert.equal(selection.digest, selectionDigest(selection));
    assert.equal(selection.inputs.length, recording.responses.length);
    for (const input of selection.inputs) {
      const body = recording.responses.find(({ url }) => url === input.url)!.body!;
      assert.equal(createHash("sha256").update(body).digest("hex"), input.sha256);
    }
    const baseline = await json<{ eligibleKeys: string[] }>(BASELINE_PATH);
    const { facts } = await collect(replayContext(recording), selection);
    const { coverage } = await json<{ coverage: { numerator: number; denominator: number } }>(COVERAGE_PATH);
    // Releases retired after the freeze are inventory: only the frozen cohort is counted.
    const found = new Set(facts.map(({ key }) => key));
    const covered = baseline.eligibleKeys.filter((key) => found.has(key)).length;
    assert.deepEqual([coverage.numerator, coverage.denominator], [covered, baseline.eligibleKeys.length]);
  });

  it("replays to the checked-in claims twice", async () => {
    const first = await collect(replayContext(recording), selection);
    assert.deepEqual(await collect(replayContext(recording), selection), first);
    assert.deepEqual(reconcile(claims, first.observed, "2027-01-01"), claims);
    const text = await readFile(REGISTRY_PATH, "utf8");
    assert.equal(spliceClaims(text, claims), text);
  });

  it("answers check() for a retired version and its live neighbor", () => {
    assert.equal(upstream("plug", "1.20.1").status, "unsupported");
    assert.match(upstream("plug", "1.20.1").conditions[0]!, /Reason code: invalid\./u);
    assert.equal(upstream("plug", "1.20.2").status, "unknown");
    assert.equal(upstream("plug", "1.20.1", "2026-01-01").status, "unknown");
  });

  it("keeps the old observation after reinstatement and reopens on a new retirement", () => {
    const releases: HexRelease[] = [{ version: "1.20.1" }, { version: "1.20.2" }];
    const reinstated = reconcile(claims, [{ name: "plug", releases }], "2027-01-10");
    assert.equal(reinstated.length, claims.length);
    const closed = reinstated.find(({ vers, purl }) => purl === "pkg:hex/plug" && vers === "vers:semver/1.20.1")!;
    assert.equal(closed.withdrawnOn, "2027-01-10");
    assert.deepEqual(registryV2Issues({ ...registry, supportContext: { claims: reinstated } }), []);
    // A release the response omits keeps its claim.
    assert.ok(reinstated.some(({ vers, withdrawnOn }) => vers === "vers:semver/1.20.0" && !withdrawnOn));

    const status = (asOf?: string) =>
      resolveSupportContext({
        purl: "pkg:hex/plug",
        version: "1.20.1",
        normalizedVersion: "1.20.1",
        ...(asOf ? { asOf } : {}),
        context: { entitlement: "unknown" },
        snapshot: { source: "test", version: asOf ?? "now", contentDigest: null },
        claims: reinstated,
      }).layers[0]!.status;
    assert.equal(status("2027-01-09"), "unsupported");
    assert.equal(status("2027-01-10"), "unknown");
    assert.equal(status(), "unknown");

    const again = reconcile(
      reinstated,
      [{ name: "plug", releases: [{ version: "1.20.1", retired: { reason: "security" } }] }],
      "2027-02-01",
    );
    assert.equal(again.length, claims.length + 1);
    assert.deepEqual(
      again.find(({ id }) => id === closed.id),
      closed,
    );
  });

  it("reads the registry protobuf and keeps an unknown reason code", () => {
    const release = (version: string, retired?: Buffer) =>
      Buffer.concat([field(1, version), ...(retired ? [field(4, retired)] : [])]);
    const archive = (reason: number) =>
      gzipSync(
        field(
          1,
          Buffer.concat([
            field(1, release("1.0.0", Buffer.concat([field(1, reason), field(2, "use 1.0.1")]))),
            field(1, release("1.0.1")),
            field(2, "demo"),
            field(3, "hexpm"),
          ]),
        ),
      );
    const { name, repository, releases } = JSON.parse(packageExcerpt(archive(2)));
    assert.deepEqual([name, repository], ["demo", "hexpm"]);
    assert.deepEqual(releases, [
      { version: "1.0.0", retired: { reason: "security", message: "use 1.0.1" } },
      { version: "1.0.1" },
    ]);
    assert.equal(JSON.parse(packageExcerpt(archive(300))).releases[0].retired.reason, "300");
    assert.throws(() => packageExcerpt(gzipSync(Buffer.from([10, 40, 1]))), /truncated/u);
  });

  it("rejects a missing repository, a wrong package and duplicate releases", async () => {
    const one = { ...selection, packages: ["plug"] };
    const answer = (body: object) => ({
      now: new Date("2027-01-10T12:00:00Z"),
      fetchText: async (url: string) => {
        assert.equal(url, packageUrl("plug"));
        return JSON.stringify(body);
      },
    });
    const releases = [{ version: "1.0.0" }];
    await assert.rejects(collect(answer({ name: "plug", releases }), one), /does not identify/u);
    await assert.rejects(collect(answer({ name: "other", repository: "hexpm", releases }), one), /does not identify/u);
    await assert.rejects(
      collect(answer({ name: "plug", repository: "hexpm", releases: [...releases, ...releases] }), one),
      /duplicate/u,
    );
  });
});
