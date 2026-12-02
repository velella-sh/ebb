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
  for (const [day, requirement] of [
    ["2027-02-30", "02"],
    ["2027-06-02", "05"],
  ] as const) {
    const changed = {
      ...fixture,
      responses: fixture.responses.map((response) =>
        response.url.endsWith("/lifecycle.json") && response.body
          ? { ...response, body: response.body.replace("2027-06-01", day) }
          : response,
      ),
    };
    const result = await readValidatedDeclarations(replayContext(changed), candidates);
    assert.deepEqual(result.declarations, []);
    assert.match(
      result.notes.join("\n"),
      new RegExp(`ELF-DECLARATION-${requirement} .*:${day === "2027-02-30" ? 1 : 4}`, "u"),
    );
  }
});
