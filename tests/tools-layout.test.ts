import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";
import { metric, metricItems } from "../tools/metrics/header.js";

function files(root: string) {
  return readdirSync(root, { recursive: true, encoding: "utf8" }).map(
    (name) => root + "/" + name.replaceAll("\\", "/"),
  );
}

test("tool scripts live in purpose folders and have recorded callers", () => {
  for (const entry of readdirSync("tools", { withFileTypes: true })) assert.ok(entry.isDirectory(), entry.name);
  const rows: { path: string; folder: string; callers: string[]; unused: boolean; oneOff: boolean }[] = JSON.parse(
    readFileSync("metrics/tools/inventory.json", "utf8"),
  ).tools;
  assert.deepEqual(
    rows.map((row) => row.path).sort(),
    files("tools")
      .filter((path) => /\.(ts|sh|py|jq)$/u.test(path))
      .sort(),
  );
  for (const row of rows) {
    assert.equal(row.folder, dirname(row.path));
    assert.ok(!row.unused && !row.oneOff && row.callers.length, row.path);
    for (const caller of row.callers) assert.ok(existsSync(caller.split("#")[0]!), caller);
  }
});

test("all JSON metrics use a topic, lowercase name and measurement header", () => {
  const part = "[a-z0-9]+(?:-[a-z0-9]+)*";
  const pathPattern = new RegExp("^metrics/(?:" + part + "/)+" + part + "(?:\\.\\d+)*\\.json$", "u");
  for (const file of files("metrics").filter((p) => p.endsWith(".json"))) {
    if (file !== "metrics/renames.json") assert.match(file, pathPattern);
    const { schemaVersion, measuredAt, commit } = JSON.parse(readFileSync(file, "utf8"));
    assert.match(schemaVersion, /^ebb\.[a-z0-9.-]+\.v\d+$/u, file);
    if (measuredAt !== null) {
      assert.match(measuredAt, /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?Z)?$/u, file);
      assert.ok(Number.isFinite(Date.parse(measuredAt)), file);
    }
    if (commit !== null) assert.match(commit, /^[a-f0-9]{40}$/u, file);
  }
  const { renames } = JSON.parse(readFileSync("metrics/renames.json", "utf8")) as { renames: Record<string, string> };
  for (const [before, after] of Object.entries(renames)) {
    assert.ok(!existsSync(before), before);
    assert.match(after, pathPattern);
    assert.ok(existsSync(after), after);
  }
});

test("metric writers preserve provenance and support historical lists", () => {
  const rows = [{ count: 0 }];
  assert.deepEqual(metricItems(JSON.stringify(metric(rows))), rows);
  assert.deepEqual(metricItems(JSON.stringify(rows)), rows);
  assert.deepEqual(metric({ date: "2026-12-01", count: 42 }), {
    schemaVersion: "ebb.metrics.v1",
    measuredAt: "2026-12-01",
    commit: null,
    date: "2026-12-01",
    count: 42,
  });
});
