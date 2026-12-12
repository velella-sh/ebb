import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { Capture, ClaimReference } from "../../tools/rule-checks/machine/claim.js";
import { machineGates } from "../../tools/rule-checks/machine/run.js";

const at = "2026-12-07";
const npmUrl = "https://registry.npmjs.org/example";
const nugetUrl = "https://api.nuget.org/v3/registration5-gz-semver2/example/index.json";
const sha = "a".repeat(40);

function rule(purl: string, vers: string, url: string, extra: Partial<RegistryV2Rule> = {}): RegistryV2Rule {
  return {
    id: "fixture.rule",
    ecosystem: "fixture",
    purl,
    vers,
    event: "deprecated",
    title: "Fixture",
    summary: "Fixture rule.",
    severity: "low",
    sources: [{ title: "Source", url, accessedAt: at }],
    provenance: { observedAt: at, reviewedAt: at, reviewer: "fixture", method: "manual" },
    ...extra,
  } as RegistryV2Rule;
}

function capture(url: string, body: string): Capture {
  return { url, body, sha256: createHash("sha256").update(body).digest("hex"), at };
}

const outcome = (results: ReturnType<Awaited<ReturnType<typeof machineGates>>>, check: string) =>
  results.find(({ entry }) => entry.check === check);

test("duplicate recorded URLs are refused and unverifiable captures are ignored", async () => {
  const live = capture(npmUrl, "{}");
  await assert.rejects(machineGates(".", [], at, { captures: [live, live], claims: {} }), /Duplicate recorded URL/);
  const candidate = rule("pkg:npm/example", "vers:npm/1.0.0", npmUrl);
  const tampered = { ...live, sha256: "0".repeat(64) };
  const future = { ...live, at: "2027-01-01" };
  for (const evidence of [tampered, future]) {
    const evaluate = await machineGates(".", [candidate], at, { captures: [evidence], claims: {} });
    assert.equal(outcome(evaluate(candidate, true), "source-reachable")?.entry.result, "skipped");
  }
});

test("an invalid VERS range is reported by the range, claim and cases gates", async () => {
  const candidate = rule("pkg:npm/example", "vers:npm/>=banana", npmUrl);
  const evaluate = await machineGates(".", [candidate], at, { captures: [capture(npmUrl, "{}")], claims: {} });
  const results = evaluate(candidate, true);
  assert.equal(outcome(results, "range-sane")?.entry.result, "fail");
  assert.equal(outcome(results, "rule-cases")?.entry.result, "skipped");
  assert.equal(outcome(results, "claim-on-source")?.reason, "Invalid VERS range");
});

test("a registry-flag deadline passes only when the cited pointer sits beside the recorded flag", async () => {
  const body = JSON.stringify({
    name: "example",
    versions: { "1.0.0": { deprecated: "Retired", sunset: "2026-12-31" } },
  });
  const live = capture(npmUrl, body);
  const claims: Record<string, ClaimReference[]> = {
    "fixture.rule": [{ url: npmUrl, sha256: live.sha256, pointer: "/versions/1.0.0/deprecated" }],
  };
  const withPointer = (pointer: string | undefined, deadline = "2026-12-31") => {
    const candidate = rule("pkg:npm/example", "vers:npm/1.0.0", npmUrl, { deadline });
    candidate.sources[0] = { ...candidate.sources[0]!, ...(pointer ? { pointer } : {}) };
    return candidate;
  };
  const run = async (candidate: RegistryV2Rule, evidence = live) => {
    const evaluate = await machineGates(".", [candidate], at, { captures: [evidence], claims });
    return outcome(evaluate(candidate, true), "date-on-source");
  };
  assert.equal((await run(withPointer("/versions/1.0.0/sunset")))?.entry.result, "pass");
  assert.match(
    (await run(withPointer("/versions/1.0.0/sunset", "2027-01-01")))?.reason ?? "",
    /absent from the located evidence/,
  );
  assert.match((await run(withPointer(undefined)))?.reason ?? "", /absent from the located evidence/);
  assert.match((await run(withPointer("/other/1.0.0/sunset")))?.reason ?? "", /absent from the located evidence/);
  assert.match((await run(withPointer("no-leading-slash")))?.reason ?? "", /absent from the located evidence/);
});

test("recorded npm and NuGet archives that are not valid JSON never verify", async () => {
  const npmBody = "not json";
  const npmDigest = createHash("sha256").update(npmBody).digest("hex");
  const npmPin = `https://raw.githubusercontent.com/velella-sh/ebb/${sha}/importer-evidence/reverify/${at}/${npmDigest}.snapshot`;
  const npm = rule("pkg:npm/example", "vers:npm/1.0.0", npmUrl);
  npm.sources[0] = { ...npm.sources[0]!, archiveUrl: npmPin, archivedAt: at };
  const nugetPin = `https://raw.githubusercontent.com/velella-sh/ebb/${sha}/importer-evidence/nuget/${at}/example.json`;
  const nuget = rule("pkg:nuget/Example", "vers:nuget/1.0.0", nugetUrl);
  nuget.sources[0] = { ...nuget.sources[0]!, archiveUrl: nugetPin, archivedAt: at };
  for (const [candidate, live, archived] of [
    [npm, capture(npmUrl, "{}"), capture(npmPin, npmBody)],
    [nuget, capture(nugetUrl, '{"items":[]}'), capture(nugetPin, "not json")],
  ] as const) {
    const evaluate = await machineGates(".", [candidate], at, { captures: [live, archived], claims: {} });
    assert.equal(outcome(evaluate(candidate, true), "archive-verified")?.entry.result, "fail");
  }
});

test("npm archive flags must be a non-empty object of plain deprecation flags", async () => {
  const candidateFor = (pin: string) => {
    const candidate = rule("pkg:npm/example", "vers:npm/1.0.0", npmUrl);
    candidate.sources[0] = { ...candidate.sources[0]!, archiveUrl: pin, archivedAt: at };
    return candidate;
  };
  const live = capture(npmUrl, JSON.stringify({ name: "example", versions: { "1.0.0": { deprecated: "x" } } }));
  const verdict = async (versions: unknown, current = live) => {
    const body = JSON.stringify({ url: npmUrl, name: "example", upstreamSha256: "b".repeat(64), versions });
    const digest = createHash("sha256").update(body).digest("hex");
    const pin = `https://raw.githubusercontent.com/velella-sh/ebb/${sha}/importer-evidence/npm-full/${at}/${digest}.json`;
    const candidate = candidateFor(pin);
    const evaluate = await machineGates(".", [candidate], at, { captures: [current, capture(pin, body)], claims: {} });
    return outcome(evaluate(candidate, true), "archive-verified")?.entry.result;
  };
  assert.equal(await verdict({ "1.0.0": { deprecated: "x" } }), "pass");
  assert.equal(await verdict({}), "fail");
  assert.equal(await verdict([]), "fail");
  assert.equal(await verdict({ "1.0.0": { deprecated: "x", extra: 1 } }), "fail");
  assert.equal(await verdict({ "1.0.0": null }), "fail");
  assert.equal(await verdict({ "9.9.9": { deprecated: "x" } }), "fail");
  const arrayVersions = capture(npmUrl, JSON.stringify({ name: "example", versions: [] }));
  assert.equal(await verdict({ "1.0.0": { deprecated: "x" } }, arrayVersions), "fail");
});
