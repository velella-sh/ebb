import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

// Runs the three bundled-data cases and the status vectors against the installed package.
const consumer = `
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { check } from "@velella/ebb";
import { createEbb } from "@velella/ebb/create";

const root = process.argv[2];
const fields = ["replacement", "replacements", "noSuccessor", "migration", "requires"];
const seen = new Set();
const read = (dir,file) => JSON.parse(readFileSync(join(root,dir,file),"utf8"));
for (const {purl,version,expected} of read("tests/stranded","vectors.json")) {
  for(const result of [check(purl,version),check(purl),createEbb({ecosystems:["npm","python","php"]}).check(purl,version)]) {
    assert.deepEqual(result.runtimeSupport,expected.runtimeSupport,purl);
    assert.equal(result.runtimeStatus,expected.runtimeStatus,purl);
    assert.equal(result.stranded,expected.stranded,purl);
  }
  const before=check(purl,version,"2026-12-19");
  assert.equal(before.runtimeSupport,undefined);
  assert.equal(before.status,check(purl,version).status);
}

// Independent vendor vectors catch both an incorrect import and lossy packing.
for (const [purl, version, status, date, successor] of [
  ["pkg:npm/aws-sdk","2.1693.0","unsupported","2025-09-08","pkg:github/aws/aws-sdk-js-v3"],
  ["pkg:maven/com.amazonaws/aws-java-sdk","1.12.700","unsupported","2025-12-31","pkg:github/aws/aws-sdk-java-v2"],
  ["pkg:maven/com.microsoft.azure/azure-servicebus","3.6.7","unsupported","2026-09-30","pkg:maven/com.azure/azure-messaging-servicebus"],
  ["pkg:npm/%40google/generativeai","0.24.1","deprecated","2025-11-30","pkg:npm/%40google/genai"],
  ["pkg:generic/github-rest-api","2022-11-28","scheduled","2028-03-10","pkg:generic/github-rest-api"],
  ["pkg:generic/google-ad-manager-soap-api","v202602","scheduled","2027-03-01","pkg:generic/google-ad-manager-api"],
  ["pkg:generic/google-ad-manager-soap-api","v202605","scheduled","2027-06-01","pkg:generic/google-ad-manager-api"],
  ["pkg:generic/google-ad-manager-soap-api","v202608","scheduled","2028-03-01","pkg:generic/google-ad-manager-api"],
]) {
  const result = check(purl,version,"2026-12-20");
  assert.equal(result.status,status,purl);
  assert.equal(result.matches[0].date,date,version);
  assert.equal(result.matches[0].replacements[0].purl,successor,version);
}
for (const [purl, version] of [
  ["pkg:generic/github-rest-api","2026-03-10"],
  ["pkg:generic/github-rest-api","2022-11-28-preview"],
  ["pkg:generic/google-ad-manager-soap-api","202602"],
  ["pkg:generic/google-ad-manager-soap-api","v202602.0"],
  ["pkg:generic/google-ad-manager-api","v202602"],
  ["pkg:maven/software.amazon.awssdk/s3","2.25.0"],
  ["pkg:npm/%40aws-sdk/client-s3","3.600.0"],
]) assert.deepEqual(check(purl,version,"2026-12-20").matches,[],purl+" "+version);

const files = readdirSync(join(root,"cases")).filter(file => file.endsWith(".json"));
const rules = new Map(files.flatMap(file => read("registry",file).rules.map(rule => [rule.id,rule])));
for (const file of files) {
  for (const sample of read("cases",file).cases) {
    if (sample.scope === "source") continue;
    const {matches} = check(sample.purl,sample.version,"2026-12-19");
    for (const id of sample.rules) {
      const match = matches.find(m => m.ruleId === id);
      assert.ok(match,id);
      const rule = rules.get(id);
      for (const field of fields) {
        const expected = field === "replacement" ? rule.replacement ?? null : rule[field];
        assert.deepEqual(match[field],expected,id + " " + field);
        if (expected != null) seen.add(field);
      }
    }
  }
}
assert.deepEqual(seen,new Set(fields));

for (const [pkg, version, status] of [
  ["protobufjs", "6.11.4", "unsupported"], ["protobufjs", "7.0.0", "ok"],
  ["socket.io", "2.3.0", "unsupported"], ["socket.io", "2.4.0", "ok"],
  ["axios", "1.22.0", "no-data"], ["nanoid", "3.0.0", "no-data"],
]) {
  const result = check("pkg:npm/" + pkg, version, "2026-12-20");
  assert.equal(result.status, status, pkg + " " + version);
  assert.equal(result.matches.length, status === "unsupported" ? 1 : 0);
}

const platform = "pkg:generic/browser-extension/";
for (const [path, manifest, status, date, successor] of [
  ["chrome/manifest","2","removed","2025-08-05","Manifest V3"],
  ["edge-consumer/manifest","2","unsupported","2026-11-30","Manifest V3"],
  ["chrome/symbol/chrome.browserAction","3","removed",null,"chrome.action"],
  ["edge/symbol/chrome.browserAction","3","removed",null,"chrome.action"],
  ["firefox/symbol/browser.extension.getURL","2","deprecated",null,"browser.runtime.getURL"],
  ["firefox/symbol/browser.extension.getURL","3","deprecated",null,"browser.runtime.getURL"],
]) {
  const result=check(platform+path,manifest);
  assert.equal(result.status,status,path);
  assert.deepEqual(result.matches.map(m=>[m.date,m.replacement]),[[date,successor]],path);
}
for (const path of ["firefox/manifest","edge-enterprise/manifest","chrome/symbol/chrome.action","firefox/symbol/browser.runtime.getURL"]) {
  assert.equal(check(platform+path,"2").coverage,"none",path);
}
for(const sample of read("cases","infrastructure.json").cases.filter(c=>c.purl.startsWith(platform))){
 assert.deepEqual(check(sample.purl,sample.version).matches.map(m=>m.ruleId),sample.rules,sample.purl);
}

const AS_OF = "2026-04-01";
const shape = ({ status, matches, coverage }) => ({ status, matches: matches.length, coverage: coverage ?? null });
const bundled = {
  affected: shape(check("pkg:generic/golang", "1.25.4", AS_OF)),
  notAffected: shape(check("pkg:generic/golang", "1.26.0", AS_OF)),
  noData: shape(check("pkg:npm/ebb-spec-unknown-example", "1.0.0", AS_OF)),
  versionless: check("pkg:npm/ebb-spec-unknown-example").status,
};

// ELF-COMPONENT-05, ELF-COMPONENT-06, ELF-COMPONENT-07
for (const [purl, version, kinds] of [
  ["pkg:github/actions-rs/cargo", "1.0.1", ["repository-archived", "publication-inactive"]],
  ["pkg:composer/doctrine/cache", "2.2.0", ["registry-abandoned"]],
  ["pkg:pypi/peppercorn", "0.6", ["publication-inactive"]],
  ["pkg:npm/bootstrap", "5.3.8", []],
]) {
  const day = "2026-12-20";
  const result = check(purl, version, day);
  assert.deepEqual((result.unmaintainedEvidence ?? []).map(({kind}) => kind), kinds, purl);
  assert.equal(Object.hasOwn(result, "unmaintainedEvidence"), kinds.length > 0, purl);
  for (const item of result.unmaintainedEvidence ?? []) {
    assert.ok(item.source.url.startsWith("https://"), purl);
    assert.equal(item.observedAt, day, purl);
  }
  assert.equal(check(purl, version, "2026-12-19").unmaintainedEvidence, undefined, purl);
  if (purl === "pkg:pypi/peppercorn") {
    assert.equal(result.status, "no-data");
    assert.deepEqual(result.matches, []);
    assert.equal(result.unmaintainedEvidence[0].confidence, "low");
    assert.equal(result.unmaintainedEvidence[0].thresholdDays, 730);
    assert.deepEqual(createEbb({ ecosystems: ["python"] }).check(purl, version, day).unmaintainedEvidence,
      result.unmaintainedEvidence);
  }
}

const path = createRequire(import.meta.url).resolve("@velella/ebb/package.json").replace("package.json", "conformance/vectors/requirements.json");
const vectors = JSON.parse(readFileSync(path, "utf8")).filter(({ id }) => id.startsWith("coverage-"));
const contract = vectors.map(({ id, rules, query, expected }) => {
  const result = createEbb({ ecosystems: [rules] }).check(query.purl, query.version, query.asOf);
  return { id, status: result.status, coverage: result.coverage ?? null, expected: [expected.status, expected.coverage ?? null] };
});
const identities = JSON.parse(readFileSync(path.replace("requirements.json", "aliases.json"), "utf8"))
  .filter(({ id }) => id.startsWith("generic-policy-"))
  .map(({ query, expected }) => {
    const result = check(query.purl, query.version, query.asOf);
    return { query, expected, status: result.status, coverage: result.coverage,
      ids: result.matches.map(m => m.ruleId), via: result.matches[0]?.matchedVia };
  });
console.log(JSON.stringify({ bundled, contract, identities }));
`;

describe("packed package reports check statuses", () => {
  it("distinguishes affected, not-affected and no-data from a clean consumer", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-statuses-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-statuses-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const { bundled, contract, identities } = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs", repoRoot], { cwd: app, encoding: "utf8" }),
      ) as {
        identities: {
          query: { purl: string; version: string };
          expected: { event: string | null; matchedRuleIds: string[]; matchedVia?: string };
          status: string;
          coverage?: string;
          ids: string[];
          via?: string;
        }[];
        bundled: Record<string, unknown>;
        contract: { id: string; status: string; coverage: string | null; expected: [string, string | null] }[];
      };

      assert.notEqual((bundled.affected as { status: string }).status, "ok");
      assert.deepEqual(bundled.notAffected, { status: "ok", matches: 0, coverage: null });
      assert.deepEqual(bundled.noData, { status: "no-data", matches: 0, coverage: "none" });
      assert.equal(bundled.versionless, "no-data");

      const page = readFileSync("docs/identifiers.md", "utf8");
      assert.equal(identities.length, 8);
      for (const { query, expected, status, coverage, ids, via } of identities) {
        assert.deepEqual(ids, expected.matchedRuleIds, query.purl);
        assert.equal(status, expected.event ?? "no-data");
        assert.equal(via, expected.matchedVia);
        assert.equal(coverage, expected.event ? undefined : "none");
        const route = coverage ? "coverage none" : (via ?? "direct");
        assert.ok(page.includes(`| \`${query.purl}\` | \`${query.version}\` | \`${status}\` | ${route} |`), query.purl);
      }

      assert.equal(contract.length, 4);
      for (const { id, status, coverage, expected } of contract) {
        assert.deepEqual([status, coverage], expected, id);
      }
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
