import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { openLineIndex, type ReleaseLineState } from "../../src/index.js";
import { buildLineIndex, type IndexRow } from "../../tools/release/build-line-index.js";

const vectors = JSON.parse(readFileSync("tests/conformance/line-index/vectors.json", "utf8")) as {
  files: { name: string; file: string }[];
  queries: { purl: string; states: ReleaseLineState[] }[];
  reject: { name: string; purl: string; file: string }[];
};
const bytes = (file: string) => new Uint8Array(Buffer.from(file, "base64"));

test("every valid vector gives the same answers", async () => {
  for (const { name, file } of vectors.files) {
    const index = await openLineIndex(bytes(file));
    for (const { purl, states } of vectors.queries)
      assert.deepEqual(await index.lookup(purl), states, `${name} ${purl}`);
  }
});

test("corrupt and truncated vectors are rejected", async () => {
  for (const { name, purl, file } of vectors.reject) {
    await assert.rejects(async () => (await openLineIndex(bytes(file))).lookup(purl), /Invalid line index/u, name);
  }
});

test("the writer reproduces the vectors' answers from rows in any order", async () => {
  const rows = vectors.queries.flatMap(({ states }) => states);
  const built = buildLineIndex(rows);
  assert.deepEqual(buildLineIndex([...rows].reverse()), built);
  const index = await openLineIndex(built);
  assert.deepEqual(index.observed, {
    composer: "2027-01-04",
    npm: "2027-01-05",
    nuget: "2027-01-04",
    pypi: "2027-01-04",
  });
  for (const { purl, states } of vectors.queries) assert.deepEqual(await index.lookup(purl), states, purl);
});

test("the writer keeps the newer of two rows for one line and refuses mixed observation days", () => {
  const row: IndexRow = {
    purl: "pkg:pypi/demo",
    line: "1",
    state: "active",
    date: "2026-01-01",
    url: "https://pypi.org/project/demo/1.0/",
    observed: "2026-02-01",
  };
  const newer = { ...row, date: "2026-01-02", url: "https://pypi.org/project/demo/1.1/" };
  assert.deepEqual(buildLineIndex([row, newer]), buildLineIndex([newer]));
  assert.throws(() => buildLineIndex([row, { ...row, line: "2", observed: "2026-02-02" }]), /Two observation days/u);
  const file = buildLineIndex([row]);
  assert.match(inflateSync(file.subarray(16 + file.readUInt32BE(8))).toString(), /"1.0"/u);
});
