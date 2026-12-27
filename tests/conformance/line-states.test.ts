import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { check, createEbb, type ReleaseLineState } from "../../src/index.js";
import { lineStates, writeLineStates } from "../../tools/importers/line-states.js";
import { releaseLines, type PackageRecord } from "../../tools/importers/registry-crawl.js";

const vectors = JSON.parse(readFileSync("tests/conformance/line-states/vectors.json", "utf8")) as {
  observed: string;
  cases: { name: string; versions: NonNullable<PackageRecord["versions"]>; states: Record<string, string> }[];
};

function record(name: string, versions: NonNullable<PackageRecord["versions"]>): PackageRecord {
  const releases = versions.map(([version, date, yanked]) => ({ version, date, yanked: !!yanked }));
  const lines = [...releaseLines("npm", releases)].map(([line, version]) => [line, { version, dependencies: {} }]);
  return { name, checked: "2027-01-01T00:00:00.000Z", versions, lines: Object.fromEntries(lines) };
}

test("line state vectors", () => {
  for (const { name, versions, states } of vectors.cases) {
    const rows = lineStates("npm", record("demo", versions), vectors.observed);
    assert.deepEqual(Object.fromEntries(rows.map((row) => [row.line, row.state])), states, name);
  }
});

test("a new release turns a quiet line active in the written file and in check", async () => {
  const directory = await mkdtemp(join(tmpdir(), "line-states-"));
  const states = async (versions: NonNullable<PackageRecord["versions"]>) => {
    await writeFile(join(directory, "npm.jsonl.gz"), gzipSync(`${JSON.stringify(record("@demo/a", versions))}\n`));
    assert.equal(await writeLineStates("npm", directory, "2027-03-10"), true);
    const text = gunzipSync(await readFile(join(directory, "npm.lines.jsonl.gz"))).toString("utf8");
    return text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as ReleaseLineState);
  };
  try {
    assert.equal(await writeLineStates("npm", directory, "2027-03-10"), false);
    const old: NonNullable<PackageRecord["versions"]> = [["4.0.0", "2023-01-01T00:00:00Z"]];
    assert.equal((await states(old))[0]!.state, "quiet");
    const rows = await states([...old, ["4.0.1", "2027-03-01T00:00:00Z"]]);
    assert.deepEqual(rows, [
      {
        purl: "pkg:npm/%40demo/a",
        line: "4",
        state: "active",
        date: "2027-03-01",
        url: "https://www.npmjs.com/package/@demo/a/v/4.0.1",
        observed: "2027-03-10",
      },
    ]);
    const purl = "pkg:npm/%40demo/a@4.0.0";
    const plain = check(purl);
    for (const run of [check, createEbb({ ecosystems: [] }).check]) {
      const { lineState, ...rest } = run(purl, "4.0.0", { lineStates: rows });
      assert.deepEqual(lineState, rows[0]);
      assert.equal(rest.status, plain.status);
      assert.equal("lineState" in run(purl, "4.0.0", { lineStates: rows, asOf: "2027-03-09" }), false);
      assert.equal("lineState" in run(purl, "5.0.0", { lineStates: rows }), false);
    }
    assert.deepEqual(check(purl, "4.0.0", { lineStates: [] }), check(purl, "4.0.0"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
