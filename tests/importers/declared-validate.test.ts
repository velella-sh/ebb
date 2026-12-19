import assert from "node:assert/strict";
import { test } from "node:test";
import { declaredBaseline, readValidatedDeclarations } from "../../tools/importers/declared-validate.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

const candidates = [{ ecosystem: "pypi", name: "Declared_Fixture", reason: "Synthetic fixture" }] as const;
const fixture = await readRecording("tests/importers/recordings/declared-pypi.json");

test("validates equivalent JSON and TOML declarations and prefers the root source", async () => {
  const {
    declarations: [verified],
    notes,
  } = await readValidatedDeclarations(replayContext(fixture), candidates);
  assert.deepEqual(notes, []);
  assert.equal(verified?.source.path, "lifecycle.json");
  assert.equal(verified?.declaration.component, "pkg:pypi/declared-fixture");

  const withoutRoot = {
    ...fixture,
    responses: fixture.responses.map((response) =>
      response.url.endsWith("/lifecycle.json") ? { url: response.url, error: "HTTP 404" } : response,
    ),
  };
  const toml = await readValidatedDeclarations(replayContext(withoutRoot), candidates);
  assert.deepEqual(toml.notes, []);
  assert.equal(toml.declarations[0]?.source.path, "pyproject.toml");
  assert.equal(toml.declarations[0]?.declaration.component, verified?.declaration.component);
});

test("an invalid source or disagreement leaves no candidate available for drafting", async () => {
  for (const [before, after, diagnostic] of [
    ["declaration.schema.json", "other.schema.json", /ELF-DECLARATION-01 lifecycle\.json:1/u],
    ["pkg:pypi/declared-fixture", "pkg:pypi/another-project", /ELF-DECLARATION-04 lifecycle\.json:1/u],
    ["2027-06-01", "2027-02-30", /ELF-DECLARATION-02 lifecycle\.json:1/u],
    ["2027-06-01", "2027-06-02", /ELF-DECLARATION-05 pyproject\.toml:4/u],
  ] as const) {
    const changed = {
      ...fixture,
      responses: fixture.responses.map((response) =>
        response.url.endsWith("/lifecycle.json") && response.body
          ? { ...response, body: response.body.replace(before, after) }
          : response,
      ),
    };
    const result = await readValidatedDeclarations(replayContext(changed), candidates);
    assert.deepEqual(result.declarations, []);
    assert.match(result.notes.join("\n"), diagnostic);
  }
});

test("the gates pass a pinned release, fail a fork and fail an unpinned source", async () => {
  const { commitGate, repositoryGate } = await import("../../tools/importers/declared-validate.js");
  const commit = "1234567890abcdef1234567890abcdef12345678";
  const source = (ref: string) => ({
    path: "lifecycle.json",
    form: "lifecycle.json" as const,
    text: "{}",
    url: `https://raw.githubusercontent.com/example-org/declared-fixture/${ref}/lifecycle.json`,
  });
  const release = (ref: string) => ({ commit, repository: "example-org/declared-fixture", sources: [source(ref)] });
  assert.equal(commitGate(release(commit)).result, "pass");
  assert.equal(commitGate(release("main")).result, "fail");

  const context = (body: string) =>
    ({
      now: new Date("2026-12-12T00:00:00Z"),
      fetchText: async () => body,
    }) as unknown as Parameters<typeof repositoryGate>[0];
  const ok = await repositoryGate(context('{"fork":false,"mirror_url":null}'), "example-org/declared-fixture");
  const fork = await repositoryGate(context('{"fork":true,"mirror_url":null}'), "example-org/declared-fixture");
  assert.deepEqual([ok.result, fork.result], ["pass", "fail"]);
});

test("the baseline counts projects that publish a declaration and those that pass every gate", async () => {
  const { declaredBaseline } = await import("../../tools/importers/declared-validate.js");
  const report = await declaredBaseline(replayContext(fixture, new Date("2026-12-03")), [
    { ecosystem: "pypi", name: "Declared_Fixture", reason: "Synthetic fixture" },
  ]);
  assert.deepEqual(
    { found: report.found, valid: report.valid, invalid: report.invalid },
    { found: 1, valid: 1, invalid: [] },
  );
});

test("a malformed pinned source remains in the audit with its parse diagnostic", async () => {
  const broken = {
    ...fixture,
    responses: fixture.responses.map((response) =>
      response.url.endsWith("/lifecycle.json") ? { ...response, body: "{" } : response,
    ),
  };
  const report = await declaredBaseline(replayContext(broken), candidates);
  assert.equal(report.found, 1);
  assert.equal(report.valid, 0);
  assert.equal(report.invalid[0]?.component, "pkg:pypi/declared-fixture");
  assert.match(report.invalid[0]!.reasons.join("\n"), /ELF-DECLARATION-04/);
});
