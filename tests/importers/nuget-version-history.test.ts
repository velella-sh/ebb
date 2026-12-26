import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { normalizeNugetVersion, registrationUrl } from "../../tools/importers/nuget-deprecation.js";
import { NUGET_CATALOG_URL } from "../../tools/importers/nuget-catalog.js";
import { NUGET_VERSION_HISTORY_COVERAGE } from "../../tools/coverage/nuget-version-history.js";
import {
  NUGET_VERSION_HISTORY_BASELINE_PATH,
  NUGET_VERSION_HISTORY_RECORDING_PATH,
  NUGET_VERSION_HISTORY_SNAPSHOTS_PATH,
  nugetCorrectionsSummary,
  nugetVersionHistoryEligibleKeys,
  nugetVersionHistoryImporter,
  readNugetHistorySnapshotsFile,
  readNugetVersionHistoryBaseline,
  readRegistration,
  reconcileNugetSnapshots,
  snapshotNugetRegistration,
  validateNugetHistorySnapshotsFile,
  versionHistoryRanges,
  type NugetRegistrationSnapshot,
  type NugetVersionHistoryState,
  type NugetVersionRecord,
} from "../../tools/importers/nuget-version-history.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { scanCheckpoint } from "../../tools/importers/scan-checkpoint.js";
import { readNugetVersionHistorySelection } from "../../tools/importers/selection/nuget-version-history.js";
import { ImporterError } from "../../tools/importers/types.js";

const selection = await readNugetVersionHistorySelection();

async function replay() {
  return replayContext(await readRecording(NUGET_VERSION_HISTORY_RECORDING_PATH));
}

function record(
  id: string,
  version: string,
  values: Partial<Pick<NugetVersionRecord, "listed" | "reasons" | "message" | "alternatePackage">> = {},
): NugetVersionRecord {
  return {
    id,
    purl: `pkg:nuget/${id}`,
    version,
    key: `pkg:nuget/${id.toLowerCase()}@${normalizeNugetVersion(version)}`,
    listed: true,
    reasons: [],
    source: `https://api.nuget.org/v3/registration5-gz-semver2/${id.toLowerCase()}/index.json`,
    ...values,
  };
}

function snapshot(id: string, entries: NugetVersionRecord[], complete = true): NugetRegistrationSnapshot {
  return {
    id,
    purl: `pkg:nuget/${id}`,
    pages: [`https://api.nuget.org/v3/registration5-gz-semver2/${id.toLowerCase()}/index.json`],
    complete,
    entries,
    digest: createHash("sha256").update(JSON.stringify(entries)).digest("hex"),
  };
}

test("the frozen selection replays the same eligible keys and coverage denominator", async () => {
  const context = await replay();
  const snapshots = [];
  for (const entry of selection.packages) snapshots.push(await snapshotNugetRegistration(context, entry.id));
  assert.deepEqual(context.unused(), []);
  const keys = nugetVersionHistoryEligibleKeys(snapshots);
  const baseline = await readNugetVersionHistoryBaseline(NUGET_VERSION_HISTORY_BASELINE_PATH, selection);
  assert.deepEqual(keys, baseline.eligibleKeys);
  assert.equal(baseline.coverageDenominator, keys.length);
  assert.equal(baseline.coverageNumerator, 0);
  for (const input of selection.inputs) {
    const response = (await readRecording(NUGET_VERSION_HISTORY_RECORDING_PATH)).responses.find(
      ({ url }) => url === input.url,
    );
    assert.equal(createHash("sha256").update(response!.body!).digest("hex"), input.sha256);
  }
});

test("traverses inline and linked pages with canonical identity and separate listed state", async () => {
  const context = await replay();
  const nest = await snapshotNugetRegistration(context, "NEST");
  assert.ok(nest.pages.length > 1);
  assert.equal(new Set(nest.entries.map(({ key }) => key)).size, nest.entries.length);
  assert.ok(nest.entries.some(({ listed }) => !listed));
  assert.ok(nest.entries.every(({ key }) => key.startsWith("pkg:nuget/nest@")));
  const mvc = await snapshotNugetRegistration(context, "microsoft.aspnetcore.mvc");
  assert.equal(mvc.id, "microsoft.aspnetcore.mvc");
  assert.ok(mvc.pages.length === 1);
  assert.equal(normalizeNugetVersion("1.0"), normalizeNugetVersion("1.0.0.0"));
  assert.equal(normalizeNugetVersion("1.0.0-Beta+5"), normalizeNugetVersion("1.0.0-beta"));
});

test("an unlisted-only version stays distinct from a deprecated neighbor with an alternate range", () => {
  const alternate = { id: "Next", range: "[2.0,3.0)" };
  const ranges = versionHistoryRanges([
    record("Example", "1.0.0", { reasons: ["Legacy"], alternatePackage: alternate }),
    record("Example", "1.5.0", { listed: false, reasons: ["Legacy"], alternatePackage: { id: "Other" } }),
    record("Example", "2.0.0", { reasons: ["Legacy"], alternatePackage: alternate }),
  ]);
  assert.deepEqual(
    ranges.map(({ versions }) => versions),
    [["1.0.0"], ["2.0.0"]],
  );
  assert.ok(ranges.every((range) => !range.versions.includes("1.5.0")));
});

test("two otherwise similar notices with different alternates stay separate", () => {
  const ranges = versionHistoryRanges([
    record("Example", "1.0.0", { reasons: ["Legacy"], message: "Move on", alternatePackage: { id: "A" } }),
    record("Example", "2.0.0", { reasons: ["Legacy"], message: "Move on", alternatePackage: { id: "B" } }),
    record("Example", "3.0.0", { reasons: ["Legacy"], message: "Move on", alternatePackage: { id: "B" } }),
  ]);
  assert.deepEqual(
    ranges.map(({ versions, alternatePackage }) => ({ versions, alternate: alternatePackage?.id })),
    [
      { versions: ["1.0.0"], alternate: "A" },
      { versions: ["2.0.0", "3.0.0"], alternate: "B" },
    ],
  );
});

test("never infers a replacement from the publisher message", async () => {
  const context = {
    now: new Date("2026-12-05"),
    async fetchText() {
      return JSON.stringify({
        items: [
          {
            items: [
              {
                catalogEntry: {
                  version: "1.0.0",
                  listed: true,
                  deprecation: { reasons: ["Legacy"], message: "Use Safe.Package 2.0 instead" },
                },
              },
            ],
          },
        ],
      });
    },
  };
  const result = await nugetVersionHistoryImporter({
    selection: { packages: [{ id: "Example", purl: "pkg:nuget/Example" }] },
  }).import(context);
  const [rule] = result.rules;
  assert.equal(rule?.replacement, undefined);
  assert.equal(rule?.replacements, undefined);
  assert.ok(!result.notes.some((note) => note.includes("requires review")));
});

test("interrupting page two and resuming produces no duplicate or accidental withdrawal", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-nuget-history-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inner = await replay();
  const first = await scanCheckpoint(inner, directory, "nest", 1);
  await assert.rejects(snapshotNugetRegistration(first, "NEST"), /request cap/);
  const resumedContext = await scanCheckpoint(inner, directory, "nest", 20);
  const resumed = await snapshotNugetRegistration(resumedContext, "NEST");
  const direct = await snapshotNugetRegistration(await replay(), "NEST");
  assert.deepEqual(resumed, direct);
  const revision = reconcileNugetSnapshots(direct, resumed);
  assert.equal(revision.complete, true);
  assert.deepEqual(revision.withdrawn, []);
  assert.equal(new Set(resumed.entries.map(({ key }) => key)).size, resumed.entries.length);
});

test("a missing page preserves the prior snapshot instead of withdrawing it", async () => {
  const context = await replay();
  const previous = await snapshotNugetRegistration(context, "NEST");
  const root = registrationUrl("NEST");
  const firstPage = previous.pages[0]!;
  const missing = `${root.slice(0, -"index.json".length)}page/missing.json`;
  const partial = await readRegistration(
    {
      now: new Date("2026-12-05"),
      async fetchText(url) {
        if (url === root) return JSON.stringify({ items: [{ "@id": firstPage }, { "@id": missing }] });
        if (url === firstPage) return JSON.stringify({ items: [] });
        throw new ImporterError(`GET ${url} failed: HTTP 404`);
      },
    },
    "NEST",
  );
  assert.equal(partial.complete, false);
  const revision = reconcileNugetSnapshots(previous, partial.snapshot);
  assert.equal(revision.preserved, true);
  assert.deepEqual(revision.withdrawn, []);
  assert.deepEqual(
    revision.unchanged,
    previous.entries.map(({ key }) => key),
  );
});

test("complete snapshots report changed and withdrawn alternatives", () => {
  const before = snapshot("Example", [
    record("Example", "1.0.0", { reasons: ["Legacy"], alternatePackage: { id: "A" } }),
    record("Example", "2.0.0", { reasons: ["Legacy"], alternatePackage: { id: "B", range: "[2.0]" } }),
    record("Example", "3.0.0", { reasons: ["Legacy"] }),
  ]);
  const after = snapshot("Example", [
    record("Example", "1.0.0", { reasons: ["Legacy"], alternatePackage: { id: "A2" } }),
    record("Example", "2.0.0", { listed: false }),
    record("Example", "4.0.0", { reasons: ["Other"] }),
  ]);
  const revision = reconcileNugetSnapshots(before, after);
  assert.equal(revision.complete, true);
  assert.equal(revision.preserved, false);
  assert.deepEqual(revision.added, ["pkg:nuget/example@4.0.0.0"]);
  assert.deepEqual(revision.withdrawn, ["pkg:nuget/example@2.0.0.0", "pkg:nuget/example@3.0.0.0"]);
  assert.deepEqual(
    revision.changed.map(({ key, before: old, after: next }) => [key, old.alternatePackage, next.alternatePackage]),
    [["pkg:nuget/example@1.0.0.0", { id: "A" }, { id: "A2" }]],
  );
});

test("an incremental run fetches only catalog changes, keeps claims and prunes clean packages", async () => {
  const cursor = "2026-12-08T00:00:00.0000000Z";
  const through = "2026-12-08T00:00:00.0000001Z";
  const page = "https://api.nuget.org/v3/catalog0/page1.json";
  const calls: string[] = [];
  const context = {
    now: new Date("2026-12-09"),
    async fetchText(url: string) {
      calls.push(url);
      if (url === NUGET_CATALOG_URL) return JSON.stringify({ items: [{ "@id": page, commitTimeStamp: through }] });
      if (url === page)
        return JSON.stringify({
          items: [
            { "nuget:id": "Changed", commitTimeStamp: through },
            { "nuget:id": "Clean", commitTimeStamp: through },
          ],
        });
      if (url === registrationUrl("Changed"))
        return JSON.stringify({
          items: [
            {
              items: [
                {
                  catalogEntry: {
                    version: "1.0.0",
                    listed: true,
                    deprecation: { reasons: ["Legacy"], alternatePackage: { id: "Next" } },
                  },
                },
              ],
            },
          ],
        });
      if (url === registrationUrl("Clean"))
        return JSON.stringify({ items: [{ items: [{ catalogEntry: { version: "1.0.0", listed: true } }] }] });
      if (url === registrationUrl("Tracked")) throw new Error("a tracked package must not be fetched again");
      throw new Error(`Unexpected request: ${url}`);
    },
  };
  const tracked: NugetVersionHistoryState["snapshots"][number] = {
    id: "Tracked",
    pages: [registrationUrl("Tracked")],
    entries: [
      {
        version: "1.0.0",
        key: "pkg:nuget/tracked@1.0.0.0",
        listed: true,
        reasons: ["Legacy"],
        alternatePackage: { id: "Next" },
      },
    ],
  };
  let saved: NugetVersionHistoryState | undefined;
  const output = await nugetVersionHistoryImporter({
    state: { cursor, packages: ["Tracked"], snapshots: [tracked] },
    selected: (next) => {
      saved = next;
    },
  }).import(context);
  assert.ok(!calls.includes(registrationUrl("Tracked")));
  assert.deepEqual(saved?.packages, ["Changed", "Tracked"]);
  assert.equal(saved?.cursor, through);
  assert.ok(output.rules.some(({ purl }) => purl === "pkg:nuget/Tracked"));
  assert.ok(output.rules.some(({ purl }) => purl === "pkg:nuget/Changed"));
  assert.ok(output.observedPurls?.includes("pkg:nuget/Tracked"));
});

test("correction replay reports withdrawn, changed and reinstated records", () => {
  const page = "https://api.nuget.org/v3/registration5-gz-semver2/example/index.json";
  const entry = (version: string, reasons: ("Legacy" | "Other")[]) => ({ version, listed: true, reasons });
  const file = validateNugetHistorySnapshotsFile({
    schemaVersion: "ebb.nuget-version-history.snapshots.v1",
    snapshots: [
      {
        id: "Example",
        capturedAt: "2026-12-05",
        complete: true,
        pages: [page],
        entries: [entry("1.0.0", ["Legacy"]), entry("2.0.0", ["Legacy"])],
      },
      {
        id: "Example",
        capturedAt: "2026-12-06",
        complete: true,
        pages: [page],
        entries: [entry("1.0.0", []), entry("2.0.0", ["Other"])],
      },
      {
        id: "Example",
        capturedAt: "2026-12-07",
        complete: true,
        pages: [page],
        entries: [entry("1.0.0", ["Legacy"]), entry("2.0.0", ["Other"])],
      },
    ],
  });
  assert.deepEqual(nugetCorrectionsSummary(file), {
    snapshots: 3,
    preserved: 0,
    added: 0,
    withdrawn: 1,
    reinstated: 1,
    changed: 1,
    unchanged: 1,
  });
});

test("the checked-in coverage report replays identically and separates cohort coverage from inventory", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-nuget-history-coverage-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, "coverage.json");
  execFileSync(process.execPath, ["dist/tools/coverage/nuget-version-history.js", "--out", output]);
  assert.equal(NUGET_VERSION_HISTORY_COVERAGE, "metrics/coverage/nuget-version-history.json");
  const checkedIn = JSON.parse(await readFile(NUGET_VERSION_HISTORY_COVERAGE, "utf8"));
  const replayed = JSON.parse(await readFile(output, "utf8"));
  assert.deepEqual(replayed, checkedIn);
  assert.equal(replayed.coverage.numerator, 204);
  assert.equal(replayed.coverage.denominator, 265);
  assert.equal(replayed.coverage.unknowns, 61);
  assert.equal(replayed.coverage.growth, 204);
  assert.equal(replayed.uniqueVerifiedFacts.growth, 204);
  assert.equal(replayed.replay.identicalOnRepeat, true);
  assert.equal(replayed.precision.ratio, 1);
  assert.ok(replayed.unresolvedRecords.some(({ listed }: { listed: boolean }) => !listed));
  assert.ok(replayed.evidence.length > 0);
  assert.ok(replayed.evidence.every(({ url }: { url: string }) => url.startsWith("https://")));
  const corrections = nugetCorrectionsSummary(
    await readNugetHistorySnapshotsFile(NUGET_VERSION_HISTORY_SNAPSHOTS_PATH),
  );
  assert.equal(corrections.preserved, 1);
  assert.equal(corrections.withdrawn, 0);
  assert.equal(corrections.changed, 0);
});

test("changed packages are read at most eight at a time and all of them are observed", async () => {
  const ids = Array.from({ length: 20 }, (_, index) => `Package${index}`);
  const through = "2026-12-21T00:00:00Z";
  const page = "https://api.nuget.org/v3/catalog0/page1.json";
  let active = 0;
  let peak = 0;
  const output = await nugetVersionHistoryImporter({
    state: { cursor: "2026-12-20T00:00:00Z", packages: [], snapshots: [] },
  }).import({
    now: new Date(through),
    async fetchText(url) {
      if (url === NUGET_CATALOG_URL) return JSON.stringify({ items: [{ "@id": page, commitTimeStamp: through }] });
      if (url === page)
        return JSON.stringify({ items: ids.map((id) => ({ "nuget:id": id, commitTimeStamp: through })) });
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setImmediate(resolve));
      active--;
      return JSON.stringify({ items: [{ items: [{ catalogEntry: { version: "1.0.0" } }] }] });
    },
  });
  assert.equal(peak, 8);
  assert.equal(output.observedPurls?.length, ids.length);
});
