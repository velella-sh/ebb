import assert from "node:assert/strict";
import { rewritePurl } from "../../tools/importers/canonical.js";
import { test } from "node:test";
import { check, replacementsFor } from "../../src/index.js";
import { classifySuccessor } from "../../src/successor-text.js";
import { versContains } from "../../src/vers.js";
import { auditSuccessors, successorKinds, markdownText } from "../../tools/rules/successors-audit.js";
import { rule } from "../coverage-report/fixture.js";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("includes each text-only rule, classifies explicit suggestions, and preserves ambiguity", () => {
  const values = [
    "npm install example",
    "Nodejs 24 or later",
    "apps.example.io/v1 Ingress",
    "Switch to Managed Example service",
    "No supported replacement",
    "Follow the current upstream recommendations",
  ];
  const rules = values.map((replacement, i) => rule(String(i), { replacement }));
  rules.push(
    rule("structured", {
      replacement: "Already structured",
      replacements: [{ purl: "pkg:npm/demo", name: "Demo", kind: "successor" }],
    }),
  );
  rules.push(rule("without"));
  const absent = {
    ...rule("absent", { replacement: "No supported replacement" }),
    noSuccessor: { reason: "vendor-names-none", source: "https://vendor.example.com/older" } as const,
  };
  const input = [...rules, absent];
  const report = auditSuccessors(input);
  assert.equal(report.rules, 9);
  assert.equal(report.textOnly, 6);
  assert.deepEqual(Object.values(report.ecosystems), [
    { rules: 9, structured: 1, noSuccessor: 1, textOnly: 6, neither: 1 },
  ]);
  assert.equal(report.missing.length, 7);
  assert.deepEqual(
    report.rows.filter(({ reviewNoSuccessor }) => reviewNoSuccessor).map(({ ruleId }) => ruleId),
    ["4"],
  );
  assert.deepEqual(
    report.rows.map(({ classification }) => classification),
    [...successorKinds],
  );
  assert.deepEqual(report, auditSuccessors(input.reverse()));
});

test("recognizes dotted API groups and explicit API version labels", () => {
  const purl = "pkg:generic/ingress";
  for (const replacement of [
    "Use APIVersion = v2",
    "See /1.example.io/v1beta2 for details",
    "See EXAMPLE..API/V2 for details",
    "Use " + "api.".repeat(15_000) + "example/v2",
  ]) {
    assert.equal(classifySuccessor(purl, replacement), "api-version");
  }
  for (const replacement of ["See example/v2", "See 1.example/v2", "See example.2api/v2", "See example.api/v2beta"]) {
    assert.equal(classifySuccessor(purl, replacement), "needs-review");
  }
});

test("runtime upgrade targets survive matching at the source branch's cutoff", () => {
  const cases = [
    ["python", "3.9.18", "2026-12-03", "python.runtime.eol-3.9-and-older", "vers:pypi/>=3.11|<3.12"],
    ["python", "3.10.14", "2026-12-03", "python.runtime.eol-3.10-and-older", "vers:pypi/>=3.11|<3.12"],
    ["python", "3.11.0", "2027-10-31", "python.runtime.eol-3.11", "vers:pypi/>=3.12|<3.13"],
    ["python", "3.12.0", "2028-10-31", "python.runtime.eol-3.12", "vers:pypi/>=3.13|<3.14"],
    ["python", "3.13.0", "2029-10-31", "python.runtime.eol-3.13", "vers:pypi/>=3.14|<3.15"],
    ["python", "3.14.0", "2030-10-31", "python.runtime.eol-3.14", "vers:pypi/>=3.15|<3.16"],
    ["bun", "0.8.1", "2026-12-03", "deno.bun.runtime.eol-0.x", "vers:semver/1.4.5"],
    ["bun", "1.0.36", "2026-12-03", "deno.bun.runtime.eol-1.0", "vers:semver/1.4.5"],
  ] as const;

  for (const [component, version, date, ruleId, vers] of cases) {
    const purl = `pkg:generic/${component}`;
    const matches = check(purl, version, date).matches;
    const [target] = matches.find((entry) => entry.ruleId === ruleId)?.replacements ?? [];
    assert.equal(target?.purl, rewritePurl(purl), ruleId);
    assert.equal(target?.kind, "upgrade", ruleId);
    assert.equal(target?.vers, vers, ruleId);
  }
  assert.deepEqual(check("pkg:github/oven-sh/bun", "1.4.5", "2026-12-03").matches, []);
});

test("Spring Boot OSS rules point to the 4.1 release line through the public replacement API", () => {
  const purl = "pkg:maven/org.springframework.boot/spring-boot";
  const versions = ["1.5.22.RELEASE", "2.7.18", "3.1.12", "3.5.16"];
  const targetRange = "vers:maven/>=4.1.0|<4.2.0-alpha";
  for (const version of versions) {
    const matches = check(purl, version, "2026-12-04").matches.filter((match) =>
      match.ruleId.includes(".end-of-support"),
    );
    assert.ok(matches.length > 0, version);
    for (const match of matches) {
      assert.equal(match.replacements?.[0]?.vers, targetRange, match.ruleId);
    }
    const [candidate] = replacementsFor(purl, version);
    assert.equal(candidate?.purl, purl, version);
    assert.equal(candidate?.kind, "upgrade", version);
    assert.equal(candidate?.vers, targetRange, version);
  }

  const releaseCandidates = ["4.1.0-RC1", "4.1.0", "4.1.3", "4.2.0-M1", "4.2.0"];
  assert.deepEqual(
    releaseCandidates.filter((version) => versContains(targetRange, version)),
    ["4.1.0", "4.1.3"],
  );
  assert.deepEqual(replacementsFor(purl, "4.1.3"), []);
});

test("removed Kubernetes flow control APIs point to stable v1 with cluster-version guidance", () => {
  for (const kind of ["FlowSchema", "PriorityLevelConfiguration"]) {
    const purl = `pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/${kind}`;
    const [target] = replacementsFor(purl, "1.0.0-beta.1");
    assert.equal(target?.purl, purl);
    assert.equal(target?.kind, "upgrade");
    assert.equal(target?.vers, "vers:semver/1.0.0");
    assert.match(target?.note ?? "", /Kubernetes 1\.29.*1\.26–1\.28/u);
    assert.deepEqual(replacementsFor(purl, "1.0.0"), []);
  }
});

const tool = "dist/tools/rules/successors-audit.js";

function run(...args: string[]) {
  return spawnSync(process.execPath, [tool, ...args], { encoding: "utf8" });
}

async function registryDir() {
  const dir = await mkdtemp(join(tmpdir(), "ebb-successors-"));
  const rules = [
    rule("text", { replacement: "Switch to | Managed `Example` service: now" }),
    rule("none", { replacement: "No supported replacement" }),
  ];
  await writeFile(join(dir, "nodejs.json"), JSON.stringify({ rules }));
  await writeFile(join(dir, "ignored.json"), JSON.stringify({ notRules: true }));
  await writeFile(join(dir, "readme.txt"), "skip");
  return dir;
}

test("markdownText escapes table syntax and collapses whitespace", () => {
  assert.equal(markdownText("  a |  b\n`c`:d <e> "), "a \\| b \\`c\\`&#58;d \\<e\\>");
});

test("the CLI prints a markdown report", async () => {
  const dir = await registryDir();
  try {
    const result = run("--registry", dir);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /# Successor coverage audit/);
    assert.match(result.stdout, /\| nodejs \| 2 \|/);
    assert.match(result.stdout, /\\\| Managed/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the CLI prints JSON and enforces --require-complete", async () => {
  const dir = await registryDir();
  try {
    const json = run("--registry", dir, "--json");
    assert.equal(json.status, 0);
    assert.equal((JSON.parse(json.stdout) as { rules: number }).rules, 2);
    const strict = run("--registry", dir, "--json", "--require-complete");
    assert.equal(strict.status, 1);
    assert.match(strict.stderr, /nodejs: text has no structured successor evidence/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the CLI fails when no rules are loaded", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-successors-empty-"));
  try {
    await mkdir(join(dir, "sub"));
    const result = run("--registry", dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /No registry rules were loaded/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("separates cited absences with a reviewed claim from outstanding source and guidance checks", () => {
  const absent = rule("reviewed", {
    noSuccessor: { reason: "vendor-names-none", source: "https://vendor.example.com/older" },
  });
  const provenance = {
    ...absent.provenance,
    checks: [{ check: "claim-on-source", result: "pass", at: "2026-11-01", tool: "fixture" }] as const,
  };
  const verified = { ...absent, provenance: { ...provenance, checks: [...provenance.checks] } };
  const audit = auditSuccessors([
    verified,
    { ...verified, id: "uncited", sources: [] },
    { ...verified, id: "named", summary: "Use another package." },
    { ...absent, id: "pending" },
  ]);
  assert.deepEqual(
    audit.followUps.map(({ ruleId, action }) => [ruleId, action]),
    [
      ["named", "review-guidance"],
      ["pending", "verify-source"],
      ["uncited", "cite-absence"],
    ],
  );
});
