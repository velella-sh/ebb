import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const toolDirectory = process.env.EBB_REPO_SCAN_FIXTURE_TOOLS;

test("the normalized SBOM preserves packages and edges when Syft changes their references", () => {
  const normalize = (root: string, a: string, b: string, reversed: boolean) => {
    const components = [
      { "bom-ref": a, name: "a", purl: "pkg:npm/a@1.0.0", version: "1.0.0" },
      { "bom-ref": b, name: "b", purl: "pkg:npm/b@2.0.0", version: "2.0.0" },
    ];
    const dependencies = [
      { ref: root, dependsOn: reversed ? [b, a] : [a, b] },
      { ref: a, dependsOn: [b] },
    ];
    return execFileSync(
      process.execPath,
      ["--experimental-strip-types", "tools/repo-scan/normalize-cyclonedx.ts", "pinned-commit"],
      {
        input: JSON.stringify({
          serialNumber: root,
          metadata: { component: { "bom-ref": root }, timestamp: root },
          components: reversed ? components.reverse() : components,
          dependencies: reversed ? dependencies.reverse() : dependencies,
        }),
        encoding: "utf8",
      },
    );
  };
  const first = normalize("source-1", "syft-a1", "syft-b1", false);
  assert.equal(first, normalize("source-2", "syft-a2", "syft-b2", true));
  assert.deepEqual(JSON.parse(first).dependencies, [
    { ref: "component-1", dependsOn: ["component-2"] },
    { ref: "pinned-commit", dependsOn: ["component-1", "component-2"] },
  ]);
});

test("two network-denied scans reproduce the exact outputs for three sample repositories", {
  skip: !toolDirectory,
}, () => {
  const root = mkdtempSync(join(tmpdir(), "ebb-repo-scan-fixture-"));
  try {
    const fixtures = join(root, "first");
    const cases = [
      {
        name: "npm",
        manifest: "package-lock.json",
        body: {
          name: "fixture",
          lockfileVersion: 3,
          packages: { "": { name: "fixture", version: "1.0.0" }, "node_modules/request": { version: "2.88.2" } },
        },
      },
      { name: "pypi", manifest: "requirements.txt", body: "Django==2.2.28\n" },
      { name: "docker", manifest: "Dockerfile", body: "FROM node:16\n" },
    ];
    for (const entry of cases) {
      const repository = join(fixtures, "fixture", entry.name);
      mkdirSync(repository, { recursive: true });
      writeFileSync(
        join(repository, entry.manifest),
        typeof entry.body === "string" ? entry.body : JSON.stringify(entry.body),
      );
    }
    const npm = join(fixtures, "fixture", "npm");
    writeFileSync(join(npm, "package.json"), JSON.stringify({ devDependencies: { "w3c-hr-time": "1.0.2" } }));
    writeFileSync(join(npm, "yarn.lock"), '# yarn lockfile v1\n\nw3c-hr-time@1.0.2:\n  version "1.0.2"\n');
    const pins = cases.map((entry, index) => ({
      repository: `fixture/${entry.name}`,
      manifestType: entry.name,
      manifest: entry.manifest,
      sha: String(index + 1).repeat(40),
      stars: 0,
      selectedOn: "2026-12-05",
    }));
    const pinsPath = join(root, "repos.json");
    writeFileSync(pinsPath, JSON.stringify(pins));
    const second = join(root, "second");
    cpSync(fixtures, second, { recursive: true });
    for (const [index, source] of [fixtures, second].entries()) {
      execFileSync(process.execPath, [
        "--experimental-strip-types",
        "tools/repo-scan/run.ts",
        pinsPath,
        toolDirectory!,
        "2026-12-05",
        join(root, `out${index}`),
        source,
      ]);
    }
    const result = readFileSync(join(root, "out0", "results.jsonl"), "utf8");
    assert.equal(result, readFileSync(join(root, "out1", "results.jsonl"), "utf8"));
    const rows = result
      .trim()
      .split("\n")
      .map((row) => JSON.parse(row));
    assert.deepEqual(
      rows.map((row) => row.pin.manifestType),
      ["docker", "npm", "pypi"],
    );
    assert.ok(rows.every((row) => /^[a-f0-9]{64}$/u.test(row.sbomSha256) && row.ebb.summary.total > 0));
    assert.ok(rows[1].components.some(({ purl }: { purl: string }) => purl === "pkg:npm/w3c-hr-time@1.0.2"));
    const fixtureOutput = process.env.EBB_REPO_SCAN_FIXTURE_OUTPUT;
    if (fixtureOutput) writeFileSync(fixtureOutput, result);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
