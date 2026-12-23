import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { measure } from "../../tools/release/product-coverage.js";
import { cli, sandbox } from "../importers/sandbox.js";

test("replays product coverage from a packed archive", async () => {
  const directory = await sandbox();
  await mkdir(join(directory, "package/registry/tables"), { recursive: true });
  await writeFile(join(directory, "package/package.json"), '{"version":"0.2.9"}');
  const registry = await readFile("registry/python.json", "utf8");
  await writeFile(join(directory, "package/registry/python.json"), registry);
  await writeFile(join(directory, "package/registry/other.json"), '{"schemaVersion":"other"}');
  const history = { products: [{ purls: ["pkg:generic/history"] }] };
  await writeFile(join(directory, "package/registry/tables/release-history.json"), JSON.stringify(history));
  execFileSync("tar", ["-czf", "candidate.tgz", "package"], { cwd: directory });

  const rule = (JSON.parse(registry) as { rules: { purl: string }[] }).rules[0]!;
  const catalog = {
    products: 3,
    categories: { all: ["covered", "published", "missing"] },
    identities: { covered: [rule.purl], published: ["pkg:generic/history"] },
  };
  const candidate = { version: "0.2.9", ...measure(catalog, new Set([rule.purl]), new Set(["pkg:generic/history"])) };
  await writeFile(
    join(directory, "metrics/coverage/products-0.2.9.json"),
    JSON.stringify({ catalog, candidate, baseline: candidate }),
  );
  const replayed = await cli(directory, "release/product-coverage", ["candidate.tgz"]);
  assert.equal(replayed.code, 0, replayed.stderr);
  assert.equal(JSON.parse(replayed.stdout).candidate, 1);
});
