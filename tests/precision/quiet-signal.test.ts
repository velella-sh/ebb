import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import { labelLines, measure, report, RESULT_FILE, SET_FILE } from "../../tools/precision/quiet-signal.js";
import { caseMatcher } from "../../tools/rules/rule-cases.js";

const rule = (id: string, event: string, vers: string, deadline?: string) =>
  ({ id, event, purl: "pkg:npm/demo", vers, ...(deadline ? { deadline } : {}) }) as RegistryV2Rule;

const rules = [
  rule("one", "end-of-life", "vers:npm/>=1.0.0|<2.0.0", "2025-01-01"),
  rule("two", "scheduled-end-of-life", "vers:npm/>=2.1.0|<3.0.0", "2028-01-01"),
  rule("three", "end-of-support", "vers:npm/>=3.0.0|<3.1.0", "2025-01-01"),
  rule("four", "deprecated", "vers:npm/>=4.0.0|<5.0.0"),
];
const versions: [string, string][] = ["1.0.0", "1.1.0", "2.0.0", "2.1.0", "3.0.0", "3.1.0", "4.0.0"].map((version) => [
  version,
  "2024-06-01T00:00:00Z",
]);
const record = {
  name: "demo",
  checked: "2026-12-27T00:00:00Z",
  versions,
  lines: Object.fromEntries(["1", "2", "3", "4"].map((line) => [line, { version: `${line}.0.0`, dependencies: {} }])),
};
const label = () =>
  labelLines("npm", record, new Map(rules.map((item) => [item.id, item])), caseMatcher(rules), "2026-12-27");

test("labels only what official dates cover", () => {
  const { lines, excluded } = label();
  // Line 2 is supported through 2.1; line 3 is partly dated; line 4 has no date.
  assert.deepEqual(
    lines.map((row) => [row.line, row.label, row.end, row.higher]),
    [
      ["1", "ended", "2025-01-01", true],
      ["2", "supported", "2028-01-01", true],
    ],
  );
  assert.deepEqual(excluded, ["partly-dated", "no-official-date"]);
});

test("counts false alarms and misses at each threshold", () => {
  const { lines } = label();
  const at = (months: number, signal: string) =>
    measure(lines, "2026-12-27")[0]!.results.find((row) => row.months === months && row.signal === signal)!;
  assert.equal(at(12, "silent").falseAlarms.errors, 1);
  assert.equal(at(12, "silent").misses.errors, 0);
  assert.equal(at(12, "quiet").misses.errors, 1);
  assert.equal(at(36, "silent").misses.errors, 1);
});

test("the committed rates follow from the committed set", async () => {
  assert.equal(report(await readFile(SET_FILE, "utf8")), await readFile(RESULT_FILE, "utf8"));
});
