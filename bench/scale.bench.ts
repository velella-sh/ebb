import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { packRelease } from "../tools/build/pack-minify.js";
import { registryBytes } from "../tools/bench/size-budget.js";
import { packRegistry } from "../tools/build/pack-registry.js";
import { readRegistries, syntheticRegistries } from "./fixtures/scale.js";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const sampleCount = 7;

const worker = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const [scenario, purl, version, matchingPurl] = process.argv.slice(2);
const start = performance.now();
const ebb = await import("@velella/ebb");
let started = performance.now();
if (scenario === "coldStart") {
  assert.equal(ebb.check(purl, version).matches.length, 0);
  started = start;
} else if (scenario === "check") {
  assert.equal(ebb.check(matchingPurl, version).matches.length, 1);
  started = performance.now();
  for (let index = 0; index < 1000; index++) ebb.check(matchingPurl, version);
} else if (scenario === "checkAll") {
  const { packages } = JSON.parse(readFileSync("package-lock-scale.json", "utf8"));
  const dependencies = Object.entries(packages).map(([path, { version }]) => ({
    purl: "pkg:npm/" + path.slice("node_modules/".length), version
  }));
  const { results, summary } = ebb.checkAll(dependencies);
  assert.equal(summary.total, 2000);
  assert.equal(summary.errors, 0);
  assert.equal(results.length, 2000);
  assert.ok(results.slice(1000).every(({ status, matches }) => status === "no-data" && matches.length === 0));
} else if (scenario === "rulesFor") {
  assert.equal(ebb.rulesFor(purl).length, 1);
}
console.log(JSON.stringify({ ms: performance.now() - started, peakRssKiB: process.resourceUsage().maxRSS }));
`;

const budgets = {
  coldStart: { medianMs: 450, p99Ms: 900, peakRssKiB: 190_000 },
  check: { medianMs: 90, p99Ms: 200, peakRssKiB: 190_000 },
  checkAll: { medianMs: 750, p99Ms: 1500, peakRssKiB: 210_000 },
  rulesFor: { medianMs: 350, p99Ms: 750, peakRssKiB: 190_000 },
  mcpStart: { medianMs: 250, p99Ms: 500, peakRssKiB: 110_000 },
};

type Scenario = keyof typeof budgets;
type Sample = { ms: number; peakRssKiB: number };

function stats(samples: Sample[]) {
  const times = samples.map(({ ms }) => ms).sort((a, b) => a - b);
  return {
    medianMs: Number(times[Math.floor(times.length / 2)]!.toFixed(3)),
    p99Ms: Number(times[Math.ceil(times.length * 0.99) - 1]!.toFixed(3)),
    peakRssKiB: Math.max(...samples.map(({ peakRssKiB }) => peakRssKiB)),
  };
}

export function runPackedScale(output: string, tarball?: string) {
  const temp = mkdtempSync(join(tmpdir(), "ebb-packed-scale-"));
  try {
    let candidate = tarball;
    if (!candidate) candidate = join(temp, packRelease({ destination: temp }).filename);
    const packOutput = execFileSync(npm, ["pack", "--dry-run", "--offline", "--ignore-scripts", "--json", candidate], {
      cwd: temp,
      encoding: "utf8",
    });
    const [pack] = JSON.parse(packOutput) as [ReturnType<typeof packRelease>];
    writeFileSync(join(temp, "package.json"), '{"private":true,"type":"module"}');
    execFileSync(npm, ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", candidate], {
      cwd: temp,
    });
    writeFileSync(join(temp, "worker.mjs"), worker);
    writeFileSync(join(temp, "rss.mjs"), 'process.on("exit", () => console.log(process.resourceUsage().maxRSS));\n');
    const installed = join(temp, "node_modules/@velella/ebb");
    const indexDir = join(installed, "dist/src/registry-index");
    const registries = readRegistries(installed);
    const byRegistry = registryBytes(pack.files, registries);
    rmSync(indexDir, { recursive: true, force: true });
    mkdirSync(indexDir);
    const env = { ...process.env, EBB_DATA_DIR: join(temp, "empty-cache"), EBB_OFFLINE: "1" };
    const fixtures = [10_000, 30_000].map((rules) => {
      const documents = syntheticRegistries(registries, rules);
      for (const [name, registry] of documents) {
        const { json, index } = packRegistry(registry, false);
        writeFileSync(join(installed, "registry", `${name}.json`), json);
        writeFileSync(join(indexDir, `${name}.json`), index);
      }
      const npmRules = documents.get("npm")!.rules;
      const packages = Object.fromEntries(
        npmRules
          .filter(({ purl }) => !/[%?#@]/u.test(purl.split("pkg:npm/")[1]!))
          .slice(0, 1000)
          .map(({ purl }) => [`node_modules/${purl.slice(8)}`, { version: "999999.0.0" }]),
      );
      assert.equal(Object.keys(packages).length, 1000);
      for (let index = 0; index < 1000; index++)
        packages[`node_modules/ebb-scale-missing-${index}`] = { version: "1.0.0" };
      writeFileSync(join(temp, "package-lock-scale.json"), JSON.stringify({ lockfileVersion: 3, packages }));
      const purl = npmRules.find(
        (rule) => rule.vers !== "vers:npm/*" && rule.vers !== "vers:all/*" && !rule.usage,
      )?.purl;
      const matchingPurl = npmRules.find((rule) => rule.vers === "vers:npm/*" && !rule.usage)?.purl;
      assert.ok(purl && matchingPurl);

      function run(scenario: Scenario): Sample {
        if (scenario === "mcpStart") {
          const start = performance.now();
          const result = execFileSync(
            process.execPath,
            ["--import", "./rss.mjs", join(installed, "dist/src/bin.js"), "mcp"],
            {
              cwd: temp,
              env,
              encoding: "utf8",
              input:
                JSON.stringify({
                  jsonrpc: "2.0",
                  id: 1,
                  method: "initialize",
                  params: {
                    protocolVersion: "2024-11-05",
                    capabilities: {},
                    clientInfo: { name: "scale", version: "1" },
                  },
                }) + "\n",
              timeout: 15_000,
              stdio: ["pipe", "pipe", "pipe"],
            },
          );
          const lines = result.trim().split("\n");
          assert.ok(
            lines.slice(0, -1).some((line) => JSON.parse(line).result?.protocolVersion),
            result,
          );
          // The preload reports peak RSS after the MCP JSON response.
          return { ms: performance.now() - start, peakRssKiB: Number(lines.at(-1)) };
        }
        const result = execFileSync(process.execPath, ["worker.mjs", scenario, purl!, "999999.0.0", matchingPurl!], {
          cwd: temp,
          env,
          encoding: "utf8",
          timeout: 15_000,
        });
        return JSON.parse(result) as Sample;
      }

      const results = Object.fromEntries(
        (Object.keys(budgets) as Scenario[]).map((scenario) => {
          const value = stats(Array.from({ length: sampleCount }, () => run(scenario)));
          for (const [metric, ceiling] of Object.entries(budgets[scenario])) {
            const actual = value[metric as keyof typeof value];
            assert.ok(
              Number.isFinite(actual) && actual > 0 && actual <= ceiling,
              `${rules} rules ${scenario} ${metric}: ${actual} exceeds ${ceiling}`,
            );
          }
          return [scenario, value];
        }),
      );
      renameSync(indexDir, `${indexDir}.disabled`);
      const eagerColdStart = stats(Array.from({ length: sampleCount }, () => run("coldStart")));
      renameSync(`${indexDir}.disabled`, indexDir);
      if (rules === 30_000) {
        const lazy = results.coldStart!;
        assert.ok(
          lazy.medianMs < eagerColdStart.medianMs && lazy.peakRssKiB < eagerColdStart.peakRssKiB,
          "The packed index must reduce first-check latency and peak RSS for 30,000 rules",
        );
      }
      return { rules, results, eagerColdStart };
    });
    const result = {
      timestamp: new Date().toISOString(),
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      run: process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null,
      package: { version: pack.version, packedBytes: pack.size, unpackedBytes: pack.unpackedSize, byRegistry },
      sampleCount,
      budgets,
      fixtures,
    };
    writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
    console.log(`Packed scale benchmark passed: ${output}`);
    return result;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runPackedScale(resolve(process.argv[2] ?? "bench-scale-results.json"), process.argv[3] && resolve(process.argv[3]));
}
