// Check package runtime observations through the installed Ebb CLI.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [vectors, binary] = process.argv.slice(2) as [string, string];
const cases: { purl: string; version: string; expected: unknown }[] = JSON.parse(readFileSync(vectors, "utf8"));
for (const { purl, version, expected } of cases) {
  const run = spawnSync(process.execPath, [binary, "check", `${purl}@${version}`, "--json"], { encoding: "utf8" });
  assert.ok(run.status === 0 || run.status === 1, run.stderr);
  const result = JSON.parse(run.stdout);
  const keys = ["runtimeSupport", "runtimeStatus", "stranded"];
  const evidence = Object.fromEntries(keys.filter((key) => key in result).map((key) => [key, result[key]]));
  assert.deepEqual(evidence, expected, `${purl}@${version}`);
}
console.log(`verified ${cases.length} runtime observations`);
