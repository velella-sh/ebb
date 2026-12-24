import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { check } from "@velella/ebb";

type Line = {
  sample: string;
  unaffectedSample: string;
  event: "end-of-life" | "end-of-support";
  deadline: string | null;
  month?: string;
  sources: string[];
  members: { purl: string; ruleId: string }[];
};
const { items, measuredAt: asOf } = JSON.parse(readFileSync("frameworks.json", "utf8")) as {
  items: { id: string; lines: Line[] }[];
  measuredAt: string;
};
const bin = "node_modules/@velella/ebb/dist/src/bin.js";

function cli(purl: string, version: string): ReturnType<typeof check> {
  const result = spawnSync(
    process.execPath,
    [bin, "check", purl, version, "--json", "--as-of", asOf, "--fail-on", "never"],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

let verified = 0;
const seen = new Set<string>();
for (const { lines } of items) {
  for (const { sample, unaffectedSample, event, deadline, month, sources, members } of lines) {
    for (const { purl, ruleId } of members) {
      const component = `${purl}@${sample}`;
      const sdk = check(purl, sample, { asOf });
      assert.deepEqual(cli(purl, sample), sdk, component);
      const match = sdk.matches.find((finding) => finding.ruleId === ruleId);
      assert.ok(match, component);
      assert.equal(match.event, event === "end-of-support" ? "unsupported" : event, component);
      assert.equal(match.date, deadline, component);
      assert.equal(match.datePrecision, month ? "month" : undefined, component);
      assert.equal(match.confidence, "confirmed", component);
      // The incumbent Angular Core rule already carries the historical Angular v20 policy.
      const expectedSources =
        ruleId === "npm.package.angular.core.v20.scheduled-end-of-life" ? sources.slice(0, 1) : sources;
      for (const url of expectedSources)
        assert.ok(
          match.sources.some((evidence) => evidence.url === url && evidence.archiveUrl),
          `${component} ${url}`,
        );
      assert.ok(
        !check(purl, unaffectedSample, { asOf }).matches.some((finding) => finding.ruleId === ruleId),
        component,
      );
      seen.add(component);
      verified++;
    }
  }
}

for (const component of [
  "pkg:npm/angular@1.8.3",
  "pkg:maven/org.springframework/spring-core@5.3.39",
  "pkg:composer/laravel/framework@8.83.0",
  "pkg:gem/rails@6.0.0",
])
  assert.ok(seen.has(component), component);

for (const [purl, version, coverage] of [
  ["pkg:npm/%40angular/router", "21.0.0", undefined],
  ["pkg:npm/svelte", "5.0.0", "none"],
  ["pkg:npm/angularjs-slider", "7.0.0", "none"],
] as const) {
  const sdk = check(purl, version, { asOf });
  assert.deepEqual(cli(purl, version), sdk);
  assert.equal(sdk.status, coverage ? "no-data" : "ok");
  assert.equal(sdk.coverage, coverage);
  assert.equal(sdk.matches.length, 0);
}
console.log(`checked ${verified} framework package and release line pairs in the SDK and CLI`);
