import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { createCompatibilityReader, firstSupporting, requirementsOf, supports } from "../../src/compat.js";
import type { CompatibilityTable } from "../../src/compat.js";

const django = "pkg:pypi/django";
const python = "pkg:generic/python";
const node = "pkg:generic/nodejs";

test("offline queries retain both rows and prefer documented runtime ranges", () => {
  const declared = requirementsOf(django, "5.1.2").find(({ kind }) => kind === "declared");
  assert.ok(declared);
  assert.match(declared.source.url, /^https:\/\/pypi\.org\//);
  const unsupported = supports(django, "5.1.2", python, "3.13");
  assert.equal(unsupported.status, "not-supported");
  assert.ok("row" in unsupported && unsupported.row.kind === "documented");
  assert.equal(supports(django, "5.1.3", python, "3.13").status, "supported");
  assert.deepEqual(supports(django, "999", python, "3.13"), { status: "unknown" });
  assert.deepEqual(supports(django, "5.1.3", node, "22"), { status: "unknown" });
  const first = firstSupporting(django, python, "3.13");
  assert.ok(first.status === "supported" && first.row.kind === "declared");
  assert.equal(first.version, "2.0a1");
});

test("records Django Python 3.14 with both tables and documented rows only", () => {
  assert.equal(requirementsOf(django, "5.2.7").length, 2);
  const earlier = supports(django, "5.2.7", python, "3.14");
  assert.equal(earlier.status, "not-supported");
  assert.ok("row" in earlier && earlier.row.kind === "documented");
  const later = supports(django, "5.2.8", python, "3.14");
  assert.equal(later.status, "supported");
  assert.ok("row" in later && later.row.kind === "documented");
  const legacyFirst = firstSupporting(django, python, "3.14");
  assert.equal(legacyFirst.status, "supported");
  if (legacyFirst.status !== "supported") throw new Error("expected supported");
  assert.equal(legacyFirst.row.kind, "declared");
  assert.equal(legacyFirst.version, "2.0a1");

  const full = JSON.parse(readFileSync("registry/tables/runtime-support.compat.json", "utf8")) as CompatibilityTable;
  const documentedOnly = createCompatibilityReader([
    {
      schemaVersion: "ebb.compat.v1",
      rows: full.rows.filter((row) => row.kind === "documented" && row.subject === django),
    },
  ]);
  assert.equal(documentedOnly.supports(django, "5.2.7", python, "3.14").status, "not-supported");
  assert.equal(documentedOnly.supports(django, "5.2.8", python, "3.14").status, "supported");
  const documentedFirst = documentedOnly.firstSupporting(django, python, "3.14");
  assert.equal(documentedFirst.status, "supported");
  if (documentedFirst.status === "supported") assert.equal(documentedFirst.version, "5.2.8");
});

test("declared evidence answers when no documented row applies", () => {
  const declared = supports("pkg:npm/next", "12.0.0", node, "16.20.0");
  assert.equal(declared.status, "supported");
  assert.ok("row" in declared && declared.row.kind === "declared");
  assert.deepEqual(supports("pkg:npm/next", "12.0.0", node, "16.20.0-rc.1"), { status: "unknown" });
});

test("compat imports without reading bundled files", () => {
  const entry = new URL("../../src/compat.js", import.meta.url).href;
  execFileSync(process.execPath, [
    "--input-type=module",
    "--eval",
    `
    import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    fs.readdirSync = () => { throw new Error("table was read"); };
    syncBuiltinESMExports();
    const { requirementsOf } = await import(${JSON.stringify(entry)});
    assert.throws(() => requirementsOf("pkg:pypi/django", "5.1.3"), /table was read/);
  `,
  ]);
});
