import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  REGISTRIES_REST_PATH,
  readRegistriesRest,
  registriesRest,
  registryRestCoverage,
  renderRegistriesRest,
  type RegistriesRestCoverage,
} from "../../tools/coverage/registries-rest.js";
import { buildCoverage, renderCoverage } from "../../tools/coverage/report.js";
import { asOf, dataVersion, newSource, oldSource, rule } from "./fixture.js";

const measurement = (candidatePurls: string[], scope = "fixture scope") => ({
  source: "https://example.com/source",
  checked: 10,
  scope,
  candidatePurls,
});

const measurements = {
  dotnet: measurement(["pkg:nuget/Old.Thing", "pkg:nuget/Other@1.0.0"]),
  php: measurement([]),
  go: measurement(["pkg:golang/example.com/mod"]),
  rust: measurement(["pkg:cargo/crate-a", "pkg:cargo/crate-b"]),
} satisfies RegistriesRestCoverage["measurements"];

const rules = [
  rule("nuget.old", { ecosystem: "dotnet", purl: "pkg:nuget/Old.Thing", event: "deprecated" }),
  rule("nuget.old.second", { ecosystem: "dotnet", purl: "pkg:nuget/Old.Thing@2", event: "deprecated" }),
  rule("nuget.eol", { ecosystem: "dotnet", purl: "pkg:nuget/Other", event: "end-of-life" }),
  rule("cargo.a", { ecosystem: "rust", purl: "pkg:cargo/crate-a", event: "deprecated" }),
  rule("cargo.outside", { ecosystem: "rust", purl: "pkg:cargo/crate-z", event: "deprecated" }),
];

test("registryRestCoverage counts deprecated rules and covered packages per cohort", () => {
  const coverage = registryRestCoverage(measurements, rules);
  assert.deepEqual(coverage.dotnet, { rules: 2, candidates: 2, covered: 1, percent: 50 });
  assert.deepEqual(coverage.php, { rules: 0, candidates: 0, covered: 0, percent: null });
  assert.deepEqual(coverage.go, { rules: 0, candidates: 1, covered: 0, percent: 0 });
  assert.deepEqual(coverage.rust, { rules: 1, candidates: 2, covered: 1, percent: 50 });
  assert.deepEqual(Object.keys(coverage), [...registriesRest]);
});

test("renderRegistriesRest renders a row per registry with a dash for an empty cohort", () => {
  const coverage: RegistriesRestCoverage = {
    observedAt: "2026-12-09",
    measurements,
    coverage: registryRestCoverage(measurements, rules),
    packedChecks: [],
  };
  const lines = renderRegistriesRest(coverage);
  assert.equal(lines[0], "## Registry deprecation coverage");
  assert.match(lines[2] ?? "", /Candidate observations from 2026-12-09/u);
  const table = lines.filter((line) => line.startsWith("| ") && !line.startsWith("| Registry"));
  assert.equal(table.length, 1 + registriesRest.length);
  assert.ok(table.includes("| dotnet | fixture scope | 10 | 2 | 2 | 1 (50%) |"));
  assert.ok(table.includes("| php | fixture scope | 10 | 0 | 0 | 0 (—%) |"));
  assert.equal(lines.at(-1), "");
});

test("readRegistriesRest reads the file under the given root and fails on a missing one", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ebb-registries-rest-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await assert.rejects(
    () => readRegistriesRest(root),
    (error: NodeJS.ErrnoException) => error.code === "ENOENT",
  );
  await mkdir(join(root, "metrics/coverage"), { recursive: true });
  const stored = { observedAt: "2026-12-09", measurements, coverage: {}, packedChecks: [] };
  await writeFile(join(root, REGISTRIES_REST_PATH), JSON.stringify(stored));
  assert.deepEqual(await readRegistriesRest(root), stored);
  const real = await readRegistriesRest();
  assert.deepEqual(Object.keys(real.measurements), [...registriesRest]);
});

test("running the script recomputes coverage from the registry files in the working directory", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "ebb-registries-rest-run-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, "metrics/coverage"), { recursive: true });
  await mkdir(join(cwd, "registry"), { recursive: true });
  const stale = { observedAt: "2026-12-09", measurements, coverage: { stale: true }, packedChecks: [] };
  await writeFile(join(cwd, REGISTRIES_REST_PATH), JSON.stringify(stale));
  await Promise.all(
    registriesRest.map((ecosystem) =>
      writeFile(
        join(cwd, "registry", `${ecosystem}.json`),
        JSON.stringify({ rules: rules.filter((entry) => entry.ecosystem === ecosystem) }),
      ),
    ),
  );
  const result = spawnSync(process.execPath, [resolve("dist/tools/coverage/registries-rest.js")], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const written = JSON.parse(await readFile(join(cwd, REGISTRIES_REST_PATH), "utf8")) as RegistriesRestCoverage;
  assert.deepEqual(written.coverage, registryRestCoverage(measurements, rules));
});

test("buildCoverage and renderCoverage include the registry expansion section", () => {
  const registryExpansion: RegistriesRestCoverage = {
    observedAt: "2026-11-01",
    measurements,
    coverage: registryRestCoverage(measurements, []),
    packedChecks: [],
  };
  const report = buildCoverage({
    asOf,
    dataVersion,
    bundleSha256: "a".repeat(64),
    checkout: "b".repeat(40),
    lockSha256: "c".repeat(64),
    sourceLock: { [oldSource]: { checkedAt: "2026-11-27", status: "ok" as const }, [newSource]: {} as never },
    runtimes: [],
    freshness: { nodejs: 365 },
    rules: [...rules, rule("node.one")],
    registryExpansion,
  });
  assert.equal(report.registryExpansion?.coverage.dotnet.covered, 1);
  assert.equal(report.registryExpansion?.coverage.rust.rules, 1);
  const body = renderCoverage(report, [report.headline]);
  assert.match(body, /## Registry deprecation coverage/u);
  assert.match(body, /\| dotnet \| fixture scope \| 10 \| 2 \| 2 \| 1 \(50%\) \|/u);
});
