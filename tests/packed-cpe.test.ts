import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const consumer = String.raw`
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { check, checkAll } from "@velella/ebb";

const cliPath = createRequire(import.meta.url).resolve("@velella/ebb/package.json").replace("package.json", "dist/src/bin.js");
const cli = (...args) => execFileSync(process.execPath, [cliPath, ...args], { encoding: "utf8" });
const cpe = "cpe:2.3:a:nodejs:node.js:18.20.8:*:*:*:lts:*:*:*";
const wildcard = cpe.replace("18.20.8", "*");
const unknown = cpe.replace("node.js", "unreviewed");
const malformed = cpe.slice(0, -2);
const purl = "pkg:github/nodejs/node";
const version = "18.20.8";
const ruleId = "nodejs.runtime.eol-18";
const matches = (result) => result.matches.map(match => match.ruleId);
const purlVerdict = check(purl, version);
const aliasVerdict = check(cpe);
assert.ok(matches(purlVerdict).includes(ruleId));
assert.deepEqual(matches(aliasVerdict), matches(purlVerdict));
assert.ok(aliasVerdict.matches.every(match => match.matchedVia === "alias"));
assert.deepEqual(check(wildcard, version), aliasVerdict);
assert.deepEqual(matches(check(cpe, "24.11.0")), matches(check(purl, "24.11.0")));
const noData = { schemaVersion: 1, status: "no-data", version, matches: [], coverage: "none" };
assert.deepEqual(check(unknown), noData);
assert.deepEqual(check(malformed, version), noData);
assert.equal(check(malformed).status, "no-data");
const batch = checkAll([cpe, unknown, malformed, purl].map(purl => ({ purl, version })));
assert.deepEqual(batch.results, [aliasVerdict, noData, noData, purlVerdict]);
assert.equal(batch.summary.errors, 0);
const checkCli = (...args) => JSON.parse(cli("check", ...args, "--json", "--fail-on", "none"));
assert.deepEqual(checkCli(cpe), aliasVerdict);
assert.deepEqual(checkCli(unknown), noData);
assert.deepEqual(checkCli(malformed, version), noData);
assert.equal(checkCli(malformed).status, "no-data");
assert.match(cli("check", unknown), /no-data/);
assert.match(cli("check", unknown, "--format", "markdown"), /no lifecycle data/);

function enrich(input) {
  writeFileSync("bom.json", JSON.stringify(input));
  const summary = JSON.parse(cli("sbom", "enrich", "bom.json", "--out", "enriched.json"));
  return { summary, document: JSON.parse(readFileSync("enriched.json", "utf8")) };
}
const cdx = enrich({
  bomFormat: "CycloneDX", specVersion: "1.6", version: 1,
  components: [
    {type: "application", name: "node", cpe},
    {type: "application", name: "wildcard", cpe: wildcard, version},
    {type: "application", name: "conflict", cpe, version: "24.11.0"},
    {type: "application", name: "unknown", cpe: unknown},
    {type: "application", name: "malformed", cpe: malformed, version},
    {type: "application", name: "purl-first", purl, cpe: unknown, version},
    {type: "application", name: "no-remapping-purl", purl: "pkg:npm/ebb-cpe-unknown-fixture", cpe, version},
  ],
});
assert.deepEqual(cdx.summary, {checked: 4, enriched: 3, notIdentified: ["conflict", "unknown", "malformed"]});
for (const index of [0, 1, 5]) {
  assert.ok(cdx.document.components[index].properties.some(({name, value}) => name === "ebb:lifecycle:ruleId" && value === ruleId));
}
assert.equal(cdx.document.components[0].cpe, cpe);
assert.equal(cdx.document.components[0].purl, undefined);
assert.equal(cdx.document.components[6].properties, undefined);

const security = (referenceLocator) => ({referenceCategory: "SECURITY", referenceType: "cpe23Type", referenceLocator});
const spdx = enrich({
  spdxVersion: "SPDX-2.3", packages: [
    {name: "node", externalRefs: [security(cpe), security(cpe)]},
    {name: "ambiguous", externalRefs: [security(cpe), security("cpe:2.3:a:python:python:*:*:*:*:*:*:*:*")]},
    {name: "unknown", externalRefs: [security(unknown)]},
    {name: "malformed", externalRefs: [security(malformed)], versionInfo: version},
  ],
});
assert.deepEqual(spdx.summary, {checked: 1, enriched: 1, notIdentified: ["ambiguous", "unknown", "malformed"]});
assert.ok(spdx.document.packages[0].externalRefs.some(({referenceLocator}) => referenceLocator.endsWith(ruleId + ".json")));

const spdx3 = enrich({"@context": "https://spdx.org/rdf/3.0.1/spdx-context.jsonld", "@graph": [
  {type: "software_Package", spdxId: "urn:example:node", name: "node", externalIdentifier: {externalIdentifierType: "cpe23", identifier: cpe}},
]});
assert.deepEqual(spdx3.summary, {checked: 1, enriched: 1, notIdentified: []});
`;

test("installed check, checkAll, CLI and SBOM enrichment resolve CPE 2.3", () => {
  const directory = mkdtempSync(join(tmpdir(), "ebb-packed-cpe-"));
  try {
    const cwd = join(directory, "consumer");
    mkdirSync(cwd);
    const tarball = packageTarball(resolve("."), directory);
    writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}\n');
    execFileSync(npm, ["install", "--offline", "--no-audit", "--no-fund", tarball], { cwd, stdio: "pipe" });
    writeFileSync(join(cwd, "consumer.mjs"), consumer);
    execFileSync(process.execPath, ["consumer.mjs"], { cwd, env: { ...process.env, EBB_OFFLINE: "1" }, stdio: "pipe" });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
