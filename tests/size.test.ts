import assert from "node:assert/strict";
import { test, after, before, mock, describe } from "node:test";
import { readRegistries, syntheticRegistries } from "../bench/fixtures/scale.js";
import { packageBudgetErrors, measureSize } from "../tools/bench/size.js";
import { readSizeBudget, registryPackageBudgets } from "../tools/bench/size-budget.js";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("allowances scale by rule kind while the tarball has a hard ceiling", () => {
  const config = readSizeBudget();
  const originals = readRegistries();
  const current = registryPackageBudgets(config, originals);
  const grown = syntheticRegistries(originals, 30_000);
  const limits = registryPackageBudgets(config, grown);
  assert.ok(limits.packed > current.packed && limits.unpacked > current.unpacked);
  assert.deepEqual(limits.ruleErrors, []);
  assert.equal(registryPackageBudgets(config, syntheticRegistries(originals, 100_000)).packed, config.sizeBudget);
  assert.equal(packageBudgetErrors({ size: config.sizeBudget + 1, unpackedSize: 1 }, limits).length, 1);
  const document = originals.get("npm")!;
  const oversized = { ...document.rules[0]!, summary: "x".repeat(150_000) };
  assert.match(
    registryPackageBudgets(config, new Map([["npm", { ...document, rules: [oversized] }]])).ruleErrors[0]!,
    /rule limit/,
  );
});

describe("size scenarios", () => {
  const repoRoot = process.cwd();
  let project: string;
  let apiDir: string;
  let siteDataDir: string;

  async function writeProject(ebb: object) {
    await writeFile(
      join(project, "package.json"),
      JSON.stringify({ name: "demo", version: "1.0.0", files: ["a.txt"], ebb }),
    );
  }

  before(async () => {
    project = await mkdtemp(join(tmpdir(), "ebb-size-project-"));
    await writeFile(join(project, "a.txt"), "hello world");
    apiDir = join(project, "api");
    siteDataDir = join(project, "site-data");
    await mkdir(apiDir);
    await mkdir(join(siteDataDir, "nested"), { recursive: true });
    for (const name of ["index.json", "search-index.json", "all.json"])
      await writeFile(join(apiDir, name), "{}".repeat(500));
    await writeFile(join(siteDataDir, "index.json"), "{}");
    await writeFile(join(siteDataDir, "nested", "rule.json"), "{}".repeat(100));
  });

  after(async () => {
    process.chdir(repoRoot);
    await rm(project, { recursive: true, force: true });
  });

  test("measureSize rejects missing or invalid package budgets", async () => {
    process.chdir(project);
    try {
      await writeProject({ sizeBudget: 0, unpackedSizeBudget: 10 });
      await assert.rejects(measureSize({ apiDir, siteDataDir }), /positive integer ebb\.sizeBudget/);
    } finally {
      process.chdir(repoRoot);
    }
  });

  test("measureSize reports sizes of the packed project and the supplied output folders", async () => {
    process.chdir(project);
    const log = mock.method(console, "log", () => undefined);
    try {
      await writeProject({ sizeBudget: 10_000_000, unpackedSizeBudget: 10_000_000 });
      const result = await measureSize({ apiDir, siteDataDir });
      assert.equal(result.siteData.files, 2);
      assert.equal(result.siteData.totalBytes, 202);
      assert.ok(result.staticApi.indexGzip > 0);
      assert.equal(result.dataGzipSize, 0);
      assert.ok(result.topFiles.some(({ path }) => path === "a.txt" || path === "package.json"));
      const output = log.mock.calls.map(({ arguments: args }) => String(args[0])).join("\n");
      assert.match(output, /Package: demo@1\.0\.0/);
      assert.match(output, /Size checks passed/);
      assert.match(output, /Unpacked size by group:/);
    } finally {
      log.mock.restore();
      process.chdir(repoRoot);
    }
  });

  test("measureSize exits non-zero and names every budget that was exceeded", async () => {
    process.chdir(project);
    const log = mock.method(console, "log", () => undefined);
    const error = mock.method(console, "error", () => undefined);
    const exit = mock.method(process, "exit", ((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    try {
      await writeProject({
        sizeBudget: 1,
        unpackedSizeBudget: 1,
        siteDataBudget: 1,
        staticApiBudgets: { indexGzip: 1, searchGzip: 1, allGzip: 1 },
      });
      await assert.rejects(measureSize({ apiDir, siteDataDir }), /exit 1/);
      const messages = error.mock.calls.map(({ arguments: args }) => String(args[0])).join("\n");
      for (const expected of [
        /Packed size/,
        /Unpacked size/,
        /index\.json gzip size/,
        /search-index\.json gzip size/,
        /all\.json gzip size/,
        /Site data folder size/,
      ])
        assert.match(messages, expected);
      assert.equal(exit.mock.callCount(), 1);
    } finally {
      exit.mock.restore();
      error.mock.restore();
      log.mock.restore();
      process.chdir(repoRoot);
    }
  });

  test("measureSize generates the static API and site data when none are supplied", async () => {
    process.chdir(repoRoot);
    const log = mock.method(console, "log", () => undefined);
    try {
      const result = await measureSize({ apiDir: join(project, "none"), siteDataDir: join(project, "none-either") });
      assert.ok(result.staticApi.allGzip > 0);
      assert.ok(result.siteData.files > 0);
      assert.ok(result.dataGzipSize > 0);
    } finally {
      log.mock.restore();
    }
  });
});
