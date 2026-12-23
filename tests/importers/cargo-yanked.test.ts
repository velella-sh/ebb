import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { versContains } from "../../src/vers.js";
import { CARGO_YANKED_COVERAGE } from "../../tools/coverage/cargo-yanked.js";
import {
  CARGO_YANKED_BASELINE_PATH,
  CARGO_YANKED_RECORDING_PATH,
  CARGO_YANKED_SNAPSHOTS_PATH,
  cargoYankedCoverageReport,
  readCargoYankedBaseline,
  readCargoYankedSnapshots,
  validateCargoYankedSnapshots,
} from "../../tools/importers/cargo-yanked.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import { manifestFreshness, importerManifest } from "../../tools/importers/manifest.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import {
  CARGO_YANKING_URL,
  cargoIndexDocument,
  cargoIndexEligibleKeys,
  cargoYankCorrectionsSummary,
  cargoIndexUrl,
  indexPath,
  replayCargoIndexSnapshots,
  rustUnmaintainedImporter,
  rustYankedImporter,
  snapshotCargoIndex,
} from "../../tools/importers/rust-2.js";
import { RUST_CRATE_CANDIDATES } from "../../tools/importers/rust-candidates.js";
import { execute } from "../../tools/importers/run.js";
import {
  readCargoYankedSelection,
  validateCargoYankedSelection,
} from "../../tools/importers/selection/cargo-yanked.js";

const metricPath = CARGO_YANKED_COVERAGE;
const coverageScript = "dist/tools/coverage/cargo-yanked.js";
const readJson = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const line = (version: string, yanked: boolean, cksum = "a".repeat(64)) =>
  JSON.stringify({ name: "bytes", vers: version, cksum, yanked });

test("the frozen selection pins eligible keys, cursor, inputs and digest for replay", async () => {
  const selection = await readCargoYankedSelection();
  const baseline = await readCargoYankedBaseline(CARGO_YANKED_BASELINE_PATH, selection);
  assert.deepEqual(selection.cursor, { offset: 0, limit: 6, next: null });
  assert.deepEqual(
    selection.crates.map(({ name, purl }) => [name, purl]),
    RUST_CRATE_CANDIDATES.map((name) => [name, `pkg:cargo/${name}`]),
  );
  assert.equal(selection.inputs.length, RUST_CRATE_CANDIDATES.length);
  assert.ok(
    selection.inputs.every(
      ({ url, accessedAt, sha256: digest, pointer }) =>
        url.startsWith("https://index.crates.io/") &&
        accessedAt === "2026-12-22" &&
        /^[a-f0-9]{64}$/u.test(digest) &&
        pointer === "/lines",
    ),
  );
  assert.ok(selection.skippedScopes.length >= 3);
  assert.equal(selection.digest, baseline.selectionDigest);
  assert.equal(baseline.coverageDenominator, 37);
  assert.equal(baseline.coverageNumerator, 0);
  assert.equal(baseline.eligibleKeys.length, 37);
  assert.equal(baseline.coveredKeys.length, 0);
  assert.equal(baseline.uniqueFacts.count, 0);
  assert.throws(() => validateCargoYankedSelection({ ...selection, digest: "0".repeat(64) }), /digest does not match/u);
  assert.throws(
    () =>
      validateCargoYankedSelection({
        ...selection,
        crates: [...selection.crates, selection.crates[0]],
      }),
    /repeats|digest does not match/u,
  );

  const recording = await readRecording(CARGO_YANKED_RECORDING_PATH);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    assert.ok(response?.body, input.url);
    assert.equal(sha256(response.body), input.sha256, input.url);
  }
  const context = replayContext(recording);
  const snapshots = [];
  for (const entry of selection.crates) {
    const body = await context.fetchText(cargoIndexUrl(entry.name));
    snapshots.push(snapshotCargoIndex(entry.name, body, recording.recordedAt));
  }
  assert.deepEqual(cargoIndexEligibleKeys(snapshots), baseline.eligibleKeys);
  const first = await execute(rustYankedImporter, { replay: CARGO_YANKED_RECORDING_PATH });
  const second = await execute(rustYankedImporter, { replay: CARGO_YANKED_RECORDING_PATH });
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.rules.map(({ id }) => id),
    [
      "rust.crate.bytes.yanked",
      "rust.crate.memchr.yanked",
      "rust.crate.once-cell.yanked",
      "rust.crate.smallvec.yanked",
      "rust.crate.tempfile.yanked",
      "rust.crate.tower.yanked",
    ],
  );
  const bytes = first.rules.find(({ purl }) => purl === "pkg:cargo/bytes")!;
  assert.equal(bytes.event, "removed");
  assert.equal(bytes.vers, "vers:cargo/0.5.0|0.5.1|0.5.2|1.6.0");
  assert.ok(versContains(bytes.vers, "1.6.0") && !versContains(bytes.vers, "1.6.1"), "exactly the yanked versions");
  assert.deepEqual(
    bytes.sources.map(({ url }) => url),
    ["https://index.crates.io/by/te/bytes", CARGO_YANKING_URL],
  );
});

test("checkpointed replay resumes complete responses with the original date and preserves the prior answer", async () => {
  const selection = await readCargoYankedSelection();
  const recording = await readRecording(CARGO_YANKED_RECORDING_PATH);
  const replay = replayContext(recording);
  const full = await rustYankedImporter.import(replay);
  let reads = 0;
  const inner = {
    now: replay.now,
    fetchText(url: string, options?: Parameters<typeof replay.fetchText>[1]) {
      reads++;
      return replay.fetchText(url, options);
    },
  };
  const directory = await mkdtemp(join(tmpdir(), "ebb-cargo-yanked-"));
  try {
    const first = await scanCheckpoint(inner, directory, selection.digest, 2);
    await assert.rejects(rustYankedImporter.import(first), /request cap \(2\) reached/u);
    assert.equal(reads, 2);
    const resumed = await scanCheckpoint(
      { ...inner, now: new Date("2027-01-01T12:00:00Z") },
      directory,
      selection.digest,
      10,
    );
    const result = await rustYankedImporter.import(resumed);
    assert.equal(reads, RUST_CRATE_CANDIDATES.length);
    assert.deepEqual(result, full);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("index parsing keeps one record per version, normalizes case and path, and reports unreadable lines", () => {
  assert.deepEqual(["a", "ab", "abc", "serde", "Tokio"].map(indexPath), [
    "1/a",
    "2/ab",
    "3/a/abc",
    "se/rd/serde",
    "to/ki/tokio",
  ]);
  assert.equal(cargoIndexUrl("Tokio"), "https://index.crates.io/to/ki/tokio");
  const body = [
    line("1.0.0", false),
    "not json",
    line("2.0.0-beta.1", true),
    line("2.0.0", true),
    line("0.9.0", true),
    line("1.0.0", true),
    JSON.stringify({ name: "other", vers: "3.0.0", cksum: "b".repeat(64), yanked: false }),
    JSON.stringify({ name: "bytes", vers: "3.0.0", yanked: false }),
    "null",
    JSON.stringify({ name: "bytes", vers: "1.0.0|*", cksum: "b".repeat(64), yanked: false }),
    JSON.stringify({ name: "bytes", vers: "v1.0.0", cksum: "b".repeat(64), yanked: false }),
    JSON.stringify({ name: "bytes", vers: " 1.0.0 ", cksum: "b".repeat(64), yanked: false }),
  ].join("\n");
  const snapshot = snapshotCargoIndex("bytes", body, "2026-12-22");
  assert.deepEqual(
    snapshot.records.map(({ version, yanked, pointer }) => [version, yanked, pointer]),
    [
      ["0.9.0", true, "/lines/4/yanked"],
      ["1.0.0", false, "/lines/0/yanked"],
      ["2.0.0-beta.1", true, "/lines/2/yanked"],
      ["2.0.0", true, "/lines/3/yanked"],
    ],
    "ascending, a pre-release before its release; duplicates and malformed lines are skipped",
  );
  assert.equal(snapshot.inventoryComplete, false);
  assert.equal(snapshot.digest, sha256(body));
  assert.match(snapshot.incomplete.join("\n"), /line 2 is not JSON/u);
  assert.match(snapshot.incomplete.join("\n"), /line 6 repeats 1\.0\.0/u);
  assert.match(snapshot.incomplete.join("\n"), /line 7 does not name bytes/u);
  assert.match(snapshot.incomplete.join("\n"), /line 8 has no SHA-256 checksum/u);
  assert.match(snapshot.incomplete.join("\n"), /line 9 is not an object/u);
  assert.match(snapshot.incomplete.join("\n"), /line 10 has an invalid SemVer version 1\.0\.0\|\*/u);
  assert.match(snapshot.incomplete.join("\n"), /line 11 has an invalid SemVer version v1\.0\.0/u);
  assert.match(snapshot.incomplete.join("\n"), /line 12 has an invalid SemVer version/u);
  assert.deepEqual(cargoIndexDocument(body).lines.length, 12);
  const mixed = snapshotCargoIndex("Tokio", line("1.0.0", true).replace('"bytes"', '"tokio"'), "2026-12-22");
  assert.equal(mixed.purl, "pkg:cargo/Tokio");
  assert.equal(mixed.records[0]?.name, "tokio");
  assert.equal(mixed.inventoryComplete, true);
  assert.equal(snapshotCargoIndex("bytes", "", "2026-12-22").inventoryComplete, false);
});

test("replaying reversals keeps both transitions, deduplicates repeats and never retires the crate", async () => {
  const file = await readCargoYankedSnapshots(CARGO_YANKED_SNAPSHOTS_PATH);
  const original = JSON.stringify(file);
  const { snapshots, history } = replayCargoIndexSnapshots(file.snapshots);
  assert.equal(JSON.stringify(file), original, "replay must not rewrite the input snapshots");
  assert.deepEqual(snapshots[0]?.corrections, {
    withdrawn: [],
    reinstated: [],
    changed: [],
    added: [],
    missing: [],
    carried: [],
    unchanged: [],
  });
  assert.deepEqual(snapshots[1]?.corrections.withdrawn, [{ version: "99.9.0", cksum: "1".repeat(64) }]);
  assert.deepEqual(snapshots[1]?.corrections.unchanged, ["99.9.1"]);
  assert.deepEqual(snapshots[2]?.corrections.withdrawn, [], "the repeated yank is one observation");
  assert.deepEqual(snapshots[2]?.corrections.unchanged, ["99.9.0", "99.9.1"]);
  assert.deepEqual(snapshots[3]?.corrections.reinstated, [{ version: "99.9.0", cksum: "1".repeat(64) }]);
  assert.deepEqual(snapshots[3]?.corrections.unchanged, ["99.9.1"]);
  const demo = history.find(({ version }) => version === "99.9.0")!;
  assert.deepEqual(
    demo.observations.map(({ capturedAt, yanked }) => [capturedAt, yanked]),
    [
      ["2026-12-18", false],
      ["2026-12-19", true],
      ["2026-12-21", false],
    ],
    "consecutive identical observations are collapsed, and the withdrawal stays in the history",
  );
  assert.equal(demo.yanked, false, "the live current version is not marked retired");
  assert.equal(demo.lastChangedAt, "2026-12-21");
  assert.equal(history.find(({ version }) => version === "99.9.1")?.yanked, false);
  assert.deepEqual(cargoYankCorrectionsSummary(file.snapshots), {
    snapshots: 4,
    withdrawn: 1,
    reinstated: 1,
    changed: 0,
    added: 0,
    missing: 0,
    carried: 0,
    unchanged: 4,
  });
  assert.throws(() => validateCargoYankedSnapshots({ ...file, crate: "" }), /crate is required/u);
  assert.throws(
    () =>
      validateCargoYankedSnapshots({
        ...file,
        snapshots: [
          {
            ...file.snapshots[0],
            records: [{ ...file.snapshots[0]!.records[0]!, version: "1.0.0|*" }],
          },
        ],
      }),
    /version must be SemVer/u,
  );
  assert.throws(
    () =>
      validateCargoYankedSnapshots({
        ...file,
        snapshots: [
          {
            ...file.snapshots[0],
            records: [{ ...file.snapshots[0]!.records[0]!, version: "v99.9.0" }],
          },
        ],
      }),
    /version must be SemVer/u,
  );
});

test("a missing line or a truncated response does not reverse a prior yank", () => {
  const complete = snapshotCargoIndex("bytes", [line("1.0.0", true), line("2.0.0", true)].join("\n"), "2026-12-18");
  const missingLine = snapshotCargoIndex("bytes", line("1.0.0", true), "2026-12-19");
  const missing = replayCargoIndexSnapshots([complete, missingLine]);
  assert.deepEqual(missing.snapshots[1]?.corrections.missing, ["2.0.0"]);
  assert.deepEqual(missing.snapshots[1]?.corrections.reinstated, []);
  assert.equal(missing.history.find(({ version }) => version === "2.0.0")?.yanked, true);

  const truncated = snapshotCargoIndex(
    "bytes",
    [line("1.0.0", false), '{"name":"bytes","vers":"2.0.0","cksum":"b'.slice(0, 40)].join("\n"),
    "2026-12-20",
  );
  assert.equal(truncated.inventoryComplete, false);
  const carried = replayCargoIndexSnapshots([missingLine, truncated]);
  assert.deepEqual(carried.snapshots[1]?.corrections.carried, ["1.0.0"]);
  assert.deepEqual(carried.snapshots[1]?.corrections.reinstated, []);
  assert.equal(carried.history.find(({ version }) => version === "1.0.0")?.yanked, true, "prior answer preserved");
});

test("a line missing from an earlier response is not a first observation later", () => {
  const first = snapshotCargoIndex("bytes", line("1.0.0", true), "2026-12-18");
  const missing = snapshotCargoIndex("bytes", line("0.9.0", false), "2026-12-19");
  const truncated = snapshotCargoIndex("bytes", `${line("1.0.0", false)}\n{broken`, "2026-12-20");
  const { snapshots, history } = replayCargoIndexSnapshots([first, missing, truncated]);
  assert.deepEqual(snapshots[1]?.corrections.missing, ["1.0.0"]);
  assert.deepEqual(snapshots[2]?.corrections.added, []);
  assert.deepEqual(snapshots[2]?.corrections.reinstated, []);
  assert.ok(snapshots[2]?.corrections.carried.includes("1.0.0"));
  assert.equal(history.find(({ version }) => version === "1.0.0")?.yanked, true, "prior answer preserved");
});

test("a changed checksum with the same yank flag stays in the history", () => {
  const first = snapshotCargoIndex("bytes", line("1.0.0", true, "a".repeat(64)), "2026-12-18");
  const second = snapshotCargoIndex("bytes", line("1.0.0", true, "b".repeat(64)), "2026-12-19");
  const { snapshots, history } = replayCargoIndexSnapshots([first, second]);
  assert.equal(snapshots[1]?.corrections.changed.length, 1);
  assert.deepEqual(
    history[0]?.observations.map(({ cksum, yanked }) => [cksum, yanked]),
    [
      ["a".repeat(64), true],
      ["b".repeat(64), true],
    ],
    "different checksums are not identical observations",
  );
  assert.equal(history[0]?.yanked, true);
});

test("coverage shows new unique facts, unresolved records, freshness and precision with idempotent replay", async () => {
  const selection = await readCargoYankedSelection();
  const baseline = await readCargoYankedBaseline(CARGO_YANKED_BASELINE_PATH, selection);
  const snapshotsFile = await readCargoYankedSnapshots(CARGO_YANKED_SNAPSHOTS_PATH);
  const recording = await readRecording(CARGO_YANKED_RECORDING_PATH);
  const context = replayContext(recording);
  const snapshots = [];
  for (const entry of selection.crates) {
    const body = await context.fetchText(cargoIndexUrl(entry.name));
    snapshots.push(snapshotCargoIndex(entry.name, body, recording.recordedAt));
  }
  const [registry, cases] = await Promise.all([
    readJson<{ rules: [] }>("registry/rust.json"),
    readJson<{ cases: { purl: string; version: string; rules: string[] }[] }>("cases/rust.json"),
  ]);
  const input = {
    selection,
    baseline,
    snapshots,
    registry,
    cases: cases.cases,
    measuredAt: selection.capturedAt,
    corrections: cargoYankCorrectionsSummary(snapshotsFile.snapshots),
    replayIdentical: true,
  };
  const report = cargoYankedCoverageReport(input);
  assert.deepEqual(report, await readJson(metricPath));
  assert.deepEqual(cargoYankedCoverageReport(input), report, "a second replay changes no data");
  const measured = report as unknown as Record<string, unknown>;
  const coverage = measured.coverage as {
    numerator: number;
    denominator: number;
    unknowns: number;
    rate: number;
    growth: number;
  };
  assert.equal(coverage.denominator, 37);
  assert.equal(coverage.numerator, 34);
  assert.equal(coverage.unknowns, 3);
  assert.equal(coverage.growth, 34);
  assert.equal(coverage.rate, 34 / 37);
  assert.deepEqual(
    (measured.unresolvedRecords as { key: string; reason: string }[]).map(({ key, reason }) => [key, reason]),
    [
      ["pkg:cargo/tempfile@3.0.0", "no promoted rule matches the yanked version"],
      ["pkg:cargo/tempfile@3.0.1", "no promoted rule matches the yanked version"],
      ["pkg:cargo/tempfile@3.0.9", "no promoted rule matches the yanked version"],
    ],
  );
  assert.equal((measured.uniqueVerifiedFacts as { count: number }).count, 34);
  assert.equal((measured.uniqueVerifiedFacts as { baseline: number }).baseline, 0);
  assert.equal((measured.uniqueVerifiedFacts as { growth: number }).growth, 34);
  assert.equal((measured.inventoryGrowth as { addedRules: string[] }).addedRules.length, 5);
  assert.equal((measured.freshness as { stale: number }).stale, 0);
  assert.equal((measured.precision as { ratio: number }).ratio, 1);
  assert.ok((measured.precision as { checkedCases: number }).checkedCases > 0);
  assert.equal((measured.replay as { identicalOnRepeat: boolean }).identicalOnRepeat, true);
  assert.deepEqual(measured.corrections, {
    snapshots: 4,
    withdrawn: 1,
    reinstated: 1,
    changed: 0,
    added: 0,
    missing: 0,
    carried: 0,
    unchanged: 4,
  });
  const evidence = measured.evidence as { url: string; archiveUrl?: string; ruleId: string; cksum: string }[];
  assert.ok(evidence.length > 0);
  assert.ok(evidence.every(({ url }) => url.startsWith("https://")));
  assert.ok(evidence.every(({ cksum }) => /^[a-f0-9]{64}$/u.test(cksum)));
  assert.ok(
    evidence.some(
      ({ url, archiveUrl, ruleId }) =>
        url === "https://index.crates.io/by/te/bytes" &&
        ruleId === "rust.crate.bytes.yanked" &&
        archiveUrl?.startsWith("https://raw.githubusercontent.com/velella-sh/ebb/"),
    ),
  );

  const rules = registry.rules as {
    id: string;
    purl: string;
    event: string;
    vers: string;
    provenance?: { importer?: string; reviewer?: string; checks?: { check: string; result: string }[] };
  }[];
  const bytesRule = rules.find(({ id }) => id === "rust.crate.bytes.yanked")!;
  assert.equal(versContains(bytesRule.vers, "1.6.0"), true);
  assert.equal(versContains(bytesRule.vers, "1.6.1"), false);
  assert.equal(bytesRule.event, "removed");
  assert.equal(bytesRule.provenance?.importer, "rust-2");
  assert.equal(bytesRule.provenance?.reviewer, "ebb-gates@39");
  assert.ok(bytesRule.provenance?.checks?.every(({ result }) => result === "pass"));
  assert.ok(rules.some(({ id, event }) => id === "rust.crate.failure.unmaintained" && event === "deprecated"));
  assert.equal(
    rules.some(({ id }) => id === "rust.crate.tempfile.yanked"),
    false,
    "tempfile stays unresolved while tempdir recommends it",
  );
  assert.ok(
    cases.cases.some(
      (item) => item.purl === "pkg:cargo/bytes" && item.version === "0.5.0" && item.rules.includes(bytesRule.id),
    ),
  );
  assert.ok(
    cases.cases.some(
      (item) =>
        item.purl === "pkg:cargo/bytes" && !versContains(bytesRule.vers, item.version) && item.rules.length === 0,
    ),
  );

  const entry = importerManifest.find(({ id }) => id === "rust-2");
  assert.ok(entry);
  assert.equal(entry.schedule, "weekly");
  assert.equal(manifestFreshness().maxAgeDays["rust-2"], 90);
});

test("coverage CLI writes the checked-in report", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-cargo-yanked-cli-"));
  try {
    const out = join(directory, "report.json");
    execFileSync(process.execPath, [coverageScript, "--out", out], { cwd: process.cwd(), encoding: "utf8" });
    assert.equal(await readFile(out, "utf8"), await readFile(metricPath, "utf8"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("yanked pre-releases are listed in SemVer order, so the VERS range is canonical", async () => {
  const text = [line("2.0.0-alpha.10", true), line("2.0.0-alpha.2", true)].join("\n");
  const context = { now: new Date("2026-12-23T00:00:00Z"), fetchText: async () => text };
  const { rules } = await rustUnmaintainedImporter([], ["bytes"]).import(context as never);
  assert.equal(rules[0]?.vers, "vers:cargo/2.0.0-alpha.2|2.0.0-alpha.10");
});
