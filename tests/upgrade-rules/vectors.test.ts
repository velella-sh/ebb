import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { firstSupporting, requirementsOf, supports } from "../../src/compat.js";

type Vector = {
  id: string;
  section: string;
  subject: string;
  version: string;
  runtime: string;
  runtimeVersion: string;
  status: string;
};

test("build tool conformance vectors pass against the bundled compatibility table", async () => {
  const data = JSON.parse(await readFile("conformance/vectors/build-tools.json", "utf8")) as {
    format: string;
    supports: Vector[];
    firstSupporting: Vector[];
  };
  assert.equal(data.format, "https://velella.sh/ebb/formats/compat.v1/");
  for (const vector of data.supports) {
    assert.equal(vector.section, "#query-results", vector.id);
    const answer = supports(vector.subject, vector.version, vector.runtime, vector.runtimeVersion);
    assert.equal(answer.status, vector.status, vector.id);
    if ("row" in answer) assert.equal(answer.row.kind, "documented", vector.id);
  }
  for (const vector of data.firstSupporting) {
    assert.equal(vector.section, "#query-results", vector.id);
    const answer = firstSupporting(vector.subject, vector.runtime, vector.runtimeVersion);
    assert.equal(answer.status, vector.status, vector.id);
    assert.equal("version" in answer ? answer.version : undefined, vector.version, vector.id);
  }
});

test("AGP 8.0 returns the two minimums from the vendor release notes", () => {
  const rows = requirementsOf("pkg:generic/android/agp", "8.0.0");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0]?.requires, [
    { purl: "pkg:generic/gradle", vers: "vers:semver/>=8.0.0" },
    { purl: "pkg:generic/java", vers: "vers:intdot/>=17" },
  ]);
  assert.equal(
    rows[0]?.source.url,
    "https://developer.android.com/build/releases/agp-8-0-0-release-notes#compatibility",
  );
});
