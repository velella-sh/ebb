import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { createCompatibilityReader, requirementsOf, type CompatibilityTable } from "../../src/compat.js";
import {
  ANNOUNCEMENTS_URL,
  applyRows,
  BASELINE_PATH,
  collect,
  compact,
  CONFIG_URL,
  COVERAGE_PATH,
  packagesUrl,
  parsePackages,
  RECORDING_PATH,
  REMOVED_URL,
  SELECTION_PATH,
  selectionDigest,
  TABLE_PATH,
  type BioconductorSelection,
} from "../../tools/importers/bioconductor-lifecycle.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { ImporterError, type ImporterContext } from "../../tools/importers/types.js";

const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const selection = await json<BioconductorSelection>(SELECTION_PATH);
const recording = await readRecording(RECORDING_PATH);
const table = await json<CompatibilityTable>(TABLE_PATH);
const archiveUrl = "https://web.archive.org/web/20261223000000id_/" + ANNOUNCEMENTS_URL;
const empty: CompatibilityTable = { ...table, rows: [] };

const releaseRow = (version: string, date: string, r: string, software = 2) =>
  `<tr><td><a href="/news/bioc_${version.replace(".", "_")}_release">${version}</a></td><td>${date}</td><td>${software}</td><td>${r}</td></tr>`;

/** Bioconductor as fixed inputs: two releases and a development version. */
function bioconductor(indexes: Record<string, [string, string][] | undefined>, software = 2): ImporterContext {
  const announcements = `<table><tbody>${releaseRow("3.22", "October 30, 2025", "4.5", software)}${releaseRow("3.21", "April 16, 2025", "4.5", software)}</tbody></table>`;
  const bodies = new Map([
    [ANNOUNCEMENTS_URL, announcements],
    [archiveUrl, announcements],
    [
      CONFIG_URL,
      `release_version: "3.22"\ndevel_version: "3.23"\nr_ver_for_bioc_ver:\n  "3.21": "4.5"\n  "3.22": "4.5"\n  "3.23": "4.6"\nrelease_dates:\n  "3.21": "04/16/2025"\n  "3.22": "10/30/2025"\n`,
    ],
    [REMOVED_URL, `<h2>Packages removed with Bioconductor 3.22 release</h2><ul><li><a href="/x">gone</a></li></ul>`],
  ]);
  for (const [release, packages] of Object.entries(indexes))
    if (packages)
      bodies.set(
        packagesUrl(release),
        packages.map(([name, version]) => `Package: ${name}\nVersion: ${version}\n`).join("\n"),
      );
  return {
    now: new Date("2026-12-23T12:00:00Z"),
    async fetchText(url) {
      const body = bodies.get(url);
      if (body === undefined) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      return body;
    },
  };
}
const cohort = (releases: string[], packages: string[]): BioconductorSelection => ({
  ...selection,
  archiveUrl,
  releases,
  packages,
});

describe("Bioconductor releases and package sets", () => {
  it("freezes the cohort, inputs and denominator", async () => {
    assert.equal(selection.digest, selectionDigest(selection));
    assert.equal(selection.inputs.length, recording.responses.length);
    for (const input of selection.inputs) {
      const body = recording.responses.find(({ url }) => url === input.url)!.body!;
      // A compacted body carries the digest of the whole response it was cut from.
      const whole = /^# ebb-source sha256=(\w+)/u.exec(body)?.[1] ?? createHash("sha256").update(body).digest("hex");
      assert.equal(input.sha256, whole);
    }
    const baseline = await json<{ eligibleKeys: string[] }>(BASELINE_PATH);
    const { members, unresolved } = await collect(replayContext(recording), selection);
    // The baseline stays frozen when a later release joins the selection.
    const found = new Set(members.map(({ release, name }) => `${release}/${name}`));
    const named = new Set(unresolved.map(({ key }) => key));
    assert.ok(baseline.eligibleKeys.every((key) => found.has(key) !== named.has(key)));
    const { coverage } = await json<{ coverage: { numerator: number; denominator: number; growth: number } }>(
      COVERAGE_PATH,
    );
    assert.equal(coverage.denominator, baseline.eligibleKeys.length);
    assert.equal(coverage.numerator, baseline.eligibleKeys.filter((key) => found.has(key)).length);
    assert.ok(coverage.growth > 0);
  });

  it("replays to the checked-in rows twice", async () => {
    const first = await collect(replayContext(recording), selection);
    assert.deepEqual(await collect(replayContext(recording), selection), first);
    assert.equal(applyRows(table, first.rows).changed, 0);
  });

  it("resolves a listed package and each release to its R line, never the development one", () => {
    const r = (purl: string, version: string) =>
      requirementsOf(purl, version).flatMap(({ requires }) => requires.map(({ vers }) => vers));
    assert.deepEqual(r("pkg:bioconductor/Biobase", "2.70.0"), ["vers:intdot/>=4.5|<4.6"]);
    assert.deepEqual(r("pkg:generic/bioconductor", "3.22"), ["vers:intdot/>=4.5|<4.6"]);
    assert.deepEqual(r("pkg:generic/bioconductor", "3.25"), []);
    assert.deepEqual(r("pkg:bioconductor/Biobase", "1.0.0"), []);
    assert.deepEqual(r("pkg:bioconductor/biobase", "2.70.0"), []);
  });

  it("dates each membership by its own release", () => {
    const reader = createCompatibilityReader([table]);
    const status = (version: string, asOf: string) =>
      reader.supports("pkg:bioconductor/Biobase", version, "pkg:generic/r", "4.5.1", { asOf }).status;
    assert.equal(status("2.68.0", "2025-04-16"), "supported");
    assert.equal(status("2.70.0", "2025-04-16"), "unknown");
    assert.equal(status("2.70.0", "2025-10-30"), "supported");
  });

  it("keeps a package that a later index drops, and names why it is missing", async () => {
    const context = bioconductor({
      "3.21": [
        ["gone", "1.0.0"],
        ["moved", "1.0.0"],
      ],
      "3.22": [
        ["kept", "1.0.0"],
        ["other", "1.0.0"],
      ],
    });
    const result = await collect(context, cohort(["3.21", "3.22"], ["gone", "moved"]));
    assert.deepEqual(
      result.unresolved.filter(({ key }) => key.startsWith("3.22/")).map(({ reason }) => reason.split(":")[0]),
      ["officially-removed", "not-listed"],
    );
    assert.equal(result.rows.filter(({ subject }) => subject === "pkg:bioconductor/gone").length, 1);
    assert.deepEqual(result.development, { release: "3.23", r: "4.6" });
    assert.ok(!JSON.stringify(result.rows).includes("withdrawn"));
  });

  it("yields no claim for a missing archive and keeps the prior rows", async () => {
    const index: [string, string][] = [
      ["kept", "1.0.0"],
      ["other", "1.0.0"],
    ];
    const selected = cohort(["3.21", "3.22"], ["kept"]);
    const before = await collect(bioconductor({ "3.21": index, "3.22": index }), selected);
    const after = await collect(bioconductor({ "3.22": index }), selected);
    assert.match(after.unresolved.find(({ key }) => key === "3.21/kept")!.reason, /^archive-missing/u);
    const applied = applyRows(applyRows(empty, before.rows).table, after.rows);
    assert.equal(applied.changed, 0);
    assert.ok(applied.table.rows.some(({ id }) => id === "bioconductor.3.21.kept.1.0.0"));
  });

  it("refuses a partial response", async () => {
    const context = bioconductor({ "3.22": [["kept", "1.0.0"]] }, 100);
    await assert.rejects(collect(context, cohort(["3.22"], ["kept"])), /Partial package index/u);
    assert.throws(() => parsePackages("Package: kept\nVer"), ImporterError);
  });

  it("records only the cohort, under the digest and size of the whole index", () => {
    const body = "Package: a\nVersion: 1.0\nDepends: R\n\nPackage: b\nVersion: 2.0\n";
    const kept = compact(packagesUrl("3.22"), body, ["b"]);
    assert.ok(!kept.includes("Package: a"));
    assert.deepEqual(parsePackages(kept), { versions: new Map([["b", "2.0"]]), total: 2 });
    assert.ok(!compact(CONFIG_URL, 'release_version: "3.22"\ncontact_email: x@y.z\n', []).includes("x@y.z"));
  });
});
