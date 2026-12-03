import assert from "node:assert/strict";
import { test } from "node:test";
import { readValidatedDeclarations } from "../../tools/importers/declared-validate.js";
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
