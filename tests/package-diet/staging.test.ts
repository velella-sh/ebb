import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { decodeRegistry } from "../../src/packed/compact-registry.js";
import { packRelease } from "../../tools/build/pack-minify.js";
import { packageTarball } from "../package-tarball.js";

test("packing compacts JavaScript while preserving script directives, JSON values, and signed prediction bytes", () => {
  const directory = mkdtempSync(`${tmpdir()}/ebb-staging-test-`);
  try {
    const scripts = ["dist/src/bin.js", "dist/src/cli.js", "dist/src/data-update.js"].map(
      (path) => [path, readFileSync(path, "utf8")] as const,
    );
    const tarball = packageTarball(process.cwd(), directory);
    for (const [path, original] of scripts) {
      const shipped = execFileSync("tar", ["-xOzf", tarball, `package/${path}`], { encoding: "utf8" });
      assert.ok(Buffer.byteLength(shipped) < Buffer.byteLength(original), path);
      assert.equal(shipped.split("\n", 1)[0], original.split("\n", 1)[0], path);
      assert.equal(readFileSync(path, "utf8"), original);
    }
    const files = execFileSync("tar", ["-tzf", tarball], { encoding: "utf8" }).trim().split("\n");
    const registries = files.filter((path) => /^package\/registry\/(?:tables\/)?[^/]+\.json$/u.test(path));
    assert.ok(registries.length >= 30);
    const schemas = files.filter((path) => /^package\/schemas\/[^/]+\.schema\.json$/u.test(path));
    const conformance = files.filter((path) =>
      /^package\/conformance\/(?:[^/]+\.schema|vectors\/[^/]+)\.json$/u.test(path),
    );
    assert.ok(schemas.length > 0 && conformance.length > 0);
    let compact = 0;
    let compactBytes = 0;
    let fullBytes = 0;
    for (const path of [...registries, ...schemas, ...conformance]) {
      const repositoryPath = path.slice("package/".length);
      const original = readFileSync(repositoryPath, "utf8");
      const shipped = execFileSync("tar", ["-xOzf", tarball, path], {
        encoding: "utf8",
        maxBuffer: 2 * Buffer.byteLength(original) + 1_000_000,
      });
      const parsed = JSON.parse(shipped) as { encoding?: string };
      if (parsed.encoding === "ebb.registry.compact.v1") {
        // Ecosystem registries ship in the compact form and decode to the repository's full document.
        assert.deepEqual(decodeRegistry(parsed), JSON.parse(original), repositoryPath);
        compactBytes += Buffer.byteLength(shipped);
        fullBytes += Buffer.byteLength(JSON.stringify(JSON.parse(original)));
        compact += 1;
        assert.equal(readFileSync(repositoryPath, "utf8"), original, "packing must leave the checkout untouched");
        continue;
      }
      assert.deepEqual(parsed, JSON.parse(original), repositoryPath);
      if (repositoryPath === "registry/tables/predictions.json") {
        assert.equal(shipped, original, "preserve the signed dataset's prediction table");
      } else {
        assert.equal(shipped, JSON.stringify(JSON.parse(original)), repositoryPath);
      }
      assert.equal(readFileSync(repositoryPath, "utf8"), original, "packing must leave the checkout untouched");
    }
    assert.ok(compact >= 20, "ecosystem registries ship in the compact form");
    assert.ok(compactBytes < fullBytes, "the compact form is smaller overall");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("all package paths are covered by the size inventory", () => {
  const text = readFileSync("docs/SIZE.md", "utf8");
  const documented = [...text.matchAll(/^\| `([^\u0060]+)` \|/gmu)].map(([, path]) => path?.replace(/\/$/u, ""));
  const actual = new Set(packRelease().files.map(({ path }) => path.split("/")[0]));
  assert.deepEqual([...actual].sort(), documented.sort());
});
