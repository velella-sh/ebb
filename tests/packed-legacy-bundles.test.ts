import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");
const fixtures = join(repoRoot, "tests/fixtures/published-bundles");
const checkoutSha = "de0fac2e4500dabe0009e67214ff5f5447ce83dd";

// Runs in a clean consumer: loads each published bundle, replays the as-of verdicts, and resolves a commit SHA.
const consumer = `
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { asOf, check } from "@velella/ebb";
import { loadBundle } from "@velella/ebb/verify";
import { BUNDLE_FILE, SIGNATURE_FILE, cachedBundleDirectory, configureActiveData } from "@velella/ebb/data-source";

const [fixtures, cache] = process.argv.slice(2);
const expected = JSON.parse(readFileSync(join(fixtures, "expected.json"), "utf8"));
const report = { bundled: check("pkg:github/actions/checkout@${checkoutSha}").status, bundles: [] };
for (const { version, schemaVersion } of expected.bundles) {
  const gz = readFileSync(join(fixtures, \`ebb-data-\${version}.json.gz\`));
  const signature = readFileSync(join(fixtures, \`ebb-data-\${version}.json.sigstore.json\`), "utf8");
  if(schemaVersion==="ebb.data-bundle.v1"){assert.throws(()=>loadBundle(gz,signature),/Unsupported bundle format/);continue;}
  const loaded = loadBundle(gz, signature);
  const verdicts = Object.fromEntries(
    expected.dates.map((date) => [
      date,
      expected.lookups.map(({ purl, version: v }) => asOf(date, { rules: loaded.rules }).check(purl, v).status),
    ]),
  );
  const directory = cachedBundleDirectory(cache, version);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, BUNDLE_FILE), gz);
  writeFileSync(join(directory, SIGNATURE_FILE), signature);
  configureActiveData({ cacheDirectory: cache, pinnedVersion: version });
  report.bundles.push({ version, legacy: loaded.legacy, rules: loaded.rules.length, verdicts, pinned: check("pkg:github/actions/checkout@${checkoutSha}").status });
}
console.log(JSON.stringify(report));
`;

describe("packed package reads signed historic bundles", () => {
  it("rejects signed v1, loads published v2 bundles, replays as-of verdicts and resolves Actions SHAs from the tarball", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-legacy-bundles-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-legacy-bundles-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });

      const installed = join(app, "node_modules/@velella/ebb");
      assert.ok(
        existsSync(join(installed, "registry/github-actions-shas.json")),
        "the tarball ships github-actions-shas",
      );

      writeFileSync(join(app, "consumer.mjs"), consumer);
      const report = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs", fixtures, join(app, "cache")], { cwd: app, encoding: "utf8" }),
      ) as {
        bundled: string;
        bundles: {
          schemaVersion: string;
          version: string;
          legacy: boolean;
          rules: number;
          verdicts: unknown;
          pinned: string;
        }[];
      };

      const expected = JSON.parse(readFileSync(join(fixtures, "expected.json"), "utf8")) as {
        bundles: { schemaVersion: string; version: string; legacy: boolean; rules: number; verdicts: unknown }[];
      };
      assert.equal(report.bundled, "ok", "a commit SHA resolves through the installed SHA map");
      assert.deepEqual(
        report.bundles.map(({ pinned: _pinned, ...entry }) => entry),
        expected.bundles
          .filter((b) => b.schemaVersion === "ebb.data-bundle.v2")
          .map(({ version, legacy, rules, verdicts }) => ({ version, legacy, rules, verdicts })),
      );
      assert.ok(report.bundles.length >= 2 && report.bundles.every(({ pinned }) => pinned === "ok"));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
