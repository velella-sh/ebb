import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type AliasEntry, readProducts } from "../../tools/purl/purl-aliases-endoflife.js";
import { packageTarball } from "../package-tarball.js";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("legacy PURL resolves to the canonical rules in a clean project using the packed reader", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-public-aliases-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const tarball = packageTarball(process.cwd(), directory);
  execFileSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", tarball],
    { cwd: directory },
  );
  const result = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import { check } from "@velella/ebb"; console.log(JSON.stringify(check("pkg:generic/python", "3.10.19", "2026-12-05")));',
    ],
    { cwd: directory, encoding: "utf8" },
  );
  const { matches } = JSON.parse(result) as { matches: { ruleId: string; matchedVia?: string }[] };
  assert.ok(
    matches.some(({ ruleId, matchedVia }) => ruleId === "python.runtime.eol-3.10-and-older" && matchedVia === "alias"),
  );
});

const deployCommit = process.env.EBB_ALIAS_DEPLOY_COMMIT;
test("deployed alias bytes and coverage match the deployed commit", { skip: !deployCommit }, async () => {
  assert.match(deployCommit!, /^[a-f0-9]{40}$/u);
  const deployedFile = (name: string) => execFileSync("git", ["show", `${deployCommit}:${name}`]);
  const aliasBytes = deployedFile("registry/aliases.json");
  const { aliases } = JSON.parse(aliasBytes.toString("utf8")) as { aliases: AliasEntry[] };
  const products = readProducts(JSON.parse(deployedFile("tools/coverage/endoflife-products.json").toString("utf8")));
  const mapped = new Set(aliases.flatMap(({ endoflife }) => (endoflife ? [endoflife] : [])));
  const eligible = products.filter(({ identifiers }) => identifiers.some(({ type }) => type === "purl"));
  const total = eligible.length;
  const count = eligible.filter(({ name }) => mapped.has(name)).length;

  const [aliasResponse, coverageResponse] = await Promise.all([
    fetch(`https://velella.sh/ebb/api/v1/aliases.json?sha=${deployCommit}`, { signal: AbortSignal.timeout(15_000) }),
    fetch(`https://velella.sh/ebb/coverage-report/?sha=${deployCommit}`, { signal: AbortSignal.timeout(15_000) }),
  ]);
  assert.equal(aliasResponse.status, 200);
  assert.equal(coverageResponse.status, 200);
  const expectedHash = sha256(aliasBytes);
  assert.equal(sha256(new Uint8Array(await aliasResponse.arrayBuffer())), expectedHash);
  assert.match(
    await coverageResponse.text(),
    new RegExp(`<strong>${count} of ${total}</strong> endoflife\\.date products`, "u"),
  );
  console.log(`Public alias SHA-256 ${expectedHash}; coverage overlap ${count} of ${total}.`);
});
