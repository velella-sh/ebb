import { toolWorkspace } from "./tool-workspace.js";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { partitionTests, runTests, updateFlakes } from "../tools/testing/flaky.js";

test("a flaky test becomes overdue on day 14 and retires after a clean stretch", () => {
  const retry = { test: { name: "test", passed_on_attempt: 1 } };
  const first = updateFlakes({}, retry, "2026-12-01");
  assert.equal(first.observed.length, 1);
  assert.deepEqual(first.overdue, []);
  const day13 = updateFlakes(first.history, retry, "2026-12-14");
  assert.deepEqual(day13.overdue, []);
  const day14 = updateFlakes(day13.history, retry, "2026-12-15");
  assert.deepEqual(day14.overdue, ["test (test)"]);
  const clean = { test: { name: "test", passed_on_attempt: 0 } };
  assert.deepEqual(updateFlakes(day14.history, clean, "2026-12-28").history, day14.history);
  assert.deepEqual(updateFlakes(day14.history, clean, "2026-12-29").history, {});
});

test("detects a fixture that fails once and still rejects a persistent failure", {
  skip: !process.allowedNodeEnvironmentFlags.has("--test-rerun-failures"),
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "ebb-flaky-test-"));
  try {
    const file = join(dir, "fixture.mjs");
    const marker = join(dir, "first-attempt");
    const history = join(dir, "history.json");
    writeFileSync(history, "{}\n");
    writeFileSync(
      file,
      `
import { describe, it } from 'node:test';
import { existsSync, writeFileSync } from 'node:fs';
describe('fixture suite', () => it('fixture flake', () => {
  if (existsSync(${JSON.stringify(marker)})) return;
  writeFileSync(${JSON.stringify(marker)}, 'first');
  throw new Error('first attempt');
}));
`,
    );
    assert.equal(runTests([file], { history, rerun: true, today: "2026-12-01" }), 0);
    const flakes = Object.values(JSON.parse(readFileSync(history, "utf8")));
    assert.deepEqual(flakes, [{ name: "fixture flake", firstSeen: "2026-12-01", lastSeen: "2026-12-01" }]);
    writeFileSync(
      file,
      "import { test } from 'node:test';\ntest('fixture failure', () => { throw Error('always'); });\n",
    );
    assert.equal(runTests([file], { history, rerun: true }), 1);
    assert.deepEqual(Object.values(JSON.parse(readFileSync(history, "utf8"))), flakes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("summary writers run in series and every other suite runs once", () => {
  const files = ["vers/spec.test.ts", "cli.test.ts", "purl\\spec.test.ts", "helpers.ts", "other/spec.test.ts"];
  assert.deepEqual(partitionTests(files), {
    parallel: ["dist/tests/cli.test.js", "dist/tests/other/spec.test.js"],
    serial: ["dist/tests/purl/spec.test.js", "dist/tests/vers/spec.test.js"],
  });
});

test("the suite and coverage runners discover sources and isolate summary writes", (t) => {
  const { write, read, run, env } = toolWorkspace(t);
  env.GITHUB_STEP_SUMMARY = "summary";
  env.EBB_TEST_CONCURRENCY = "1";
  write("tests/example.test.ts", "");
  write("tests/vers/spec.test.ts", "");
  for (const path of ["example", "vers/spec"])
    write(
      "dist/tests/" + path + ".test.js",
      `require("node:fs").appendFileSync("observed","${path} "+(process.env.GITHUB_STEP_SUMMARY ?? "off")+"\\n");`,
    );
  write("dist/tests/stale.test.js", "throw Error('stale')");
  for (const mode of ["--suite", "--coverage"]) {
    const result = run("testing/flaky", mode);
    assert.equal(result.status, 0, result.stderr + result.stdout);
  }
  assert.equal(read("observed"), "example summary\nvers/spec summary\nexample off\nvers/spec off\n");
});
