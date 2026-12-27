import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { check } from "../../src/index.js";
import { resultStatuses } from "../../src/result.js";

const read = (path: string) => readFileSync(path, "utf8");
const page = read("docs/spec/status-words.md");
const rows = page.split("\n").filter((line) => line.startsWith("| "));

test("each status vector gets the documented word", () => {
  const vectors = JSON.parse(read("tests/conformance/status-words/vectors.json")) as {
    purl: string;
    version: string;
    status: string;
  }[];
  for (const { purl, version, status } of vectors) assert.equal(check(purl, version).status, status, purl);
});

test("the status words page lists every TypeScript and static API value", () => {
  for (const status of resultStatuses)
    assert.ok(
      rows.some((row) => row.startsWith(`| \`${status}\` |`)),
      status,
    );
  const api = JSON.parse(read("schemas/static-api.v1.schema.json")) as object;
  const lineStatuses = JSON.stringify(api).match(/"enum":\["ended"[^\]]*\]/)?.[0];
  assert.ok(lineStatuses, "static API line statuses");
  for (const status of JSON.parse(lineStatuses.slice('"enum":'.length)) as string[])
    assert.ok(
      rows.some((row) => row.startsWith(`| Static API line \`status\` | \`${status}\``)),
      status,
    );
});
