import { metric } from "../metrics/header.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Stryker } from "@stryker-mutator/core";

const modules = {
  "check-core": {
    mutate: ["dist/src/check-core.js"],
    tests: ['"dist/tests/check/{invalid-version,match,ok,options,order,resolve,status-contract,versionless}.test.js"'],
  },
  purl: { mutate: ["dist/src/purl.js"], tests: ['"dist/tests/purl.test.js"', '"dist/tests/purl/*.test.js"'] },
  vers: {
    mutate: ["dist/src/vers.js", "dist/src/vers/*.js"],
    tests: [
      '"dist/tests/vers*.test.js"',
      '"dist/tests/vers/{compile,distro-schemes,normalisation,roundtrip,schemes,star-empty}.test.js"',
    ],
  },
  confidence: { mutate: ["dist/src/confidence.js"], tests: ['"dist/tests/confidence.test.js"'] },
  registry: { mutate: ["dist/src/registry.js"], tests: ['"dist/tests/registry-{cache,v2-schema}.test.js"'] },
} as const;

type Score = { detected: number; total: number; percent: number };
const baseline = "metrics/tests/mutation.json";
const writeBaseline = process.argv[2] === "--write-baseline";
const floors = writeBaseline ? undefined : (JSON.parse(readFileSync(baseline, "utf8")) as Record<string, Score>);
const scores: Record<string, Score> = {};
for (const [name, { mutate, tests }] of Object.entries(modules)) {
  console.log(`Mutation testing: ${name}`);
  const results = await new Stryker({
    configFile: "stryker.config.json",
    mutate: [...mutate],
    commandRunner: { command: `node --test --test-isolation=none ${tests.join(" ")}` },
  }).runMutationTest();
  const detected = results.filter(({ status }) => status === "Killed" || status === "Timeout").length;
  const undetected = results.filter(({ status }) => status === "Survived" || status === "NoCoverage").length;
  const total = detected + undetected;
  if (
    !total ||
    results.some(({ status }) => !["Killed", "Timeout", "Survived", "NoCoverage", "Ignored"].includes(status))
  ) {
    throw new Error(`${name}: missing or invalid mutation results`);
  }
  scores[name] = { detected, total, percent: Number(((detected / total) * 100).toFixed(2)) };
  const floor = floors?.[name];
  if (floors && (!floor || !floor.total || detected * floor.total < floor.detected * total)) {
    console.error(`${name}: ${scores[name].percent}% is below its floor of ${floor?.percent ?? "(missing)"}%`);
    process.exitCode = 1;
  }
}

mkdirSync("coverage", { recursive: true });
const report = `${JSON.stringify(scores, null, 2)}\n`;
writeFileSync("coverage/mutation.json", report);
if (writeBaseline) writeFileSync(baseline, JSON.stringify(metric(scores), null, 2) + "\n");
console.log(report);
