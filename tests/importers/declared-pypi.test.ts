import assert from "node:assert/strict";
import { test } from "node:test";
import { readPyPiDeclarationSources } from "../../tools/importers/declared.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

test("replays both PyPI declaration forms at an immutable release commit", async () => {
  const replay = replayContext(await readRecording("tests/importers/recordings/declared-pypi.json"));
  const { releases, notes } = await readPyPiDeclarationSources(replay, [
    { ecosystem: "pypi", name: "Declared_Fixture" },
    { ecosystem: "pypi", name: "no-repository-fixture" },
    { ecosystem: "pypi", name: "ambiguous-tag-fixture" },
    { ecosystem: "npm", name: "replay-must-not-try-this" },
  ]);
  assert.equal(releases.length, 1);
  const [release] = releases;
  assert.ok(release);
  assert.equal(release.name, "declared-fixture");
  assert.equal(release.version, "2.0");
  assert.equal(release.commit, "1234567890abcdef1234567890abcdef12345678");
  assert.deepEqual(
    release.sources.map(({ path, url }) => [path, url]),
    ["lifecycle.json", "pyproject.toml"].map((path) => [
      path,
      `https://raw.githubusercontent.com/example-org/declared-fixture/${release.commit}/${path}`,
    ]),
  );
  assert.match(release.sources[0]?.text ?? "", /"component":"pkg:pypi\/declared-fixture"/u);
  assert.match(release.sources[1]?.text ?? "", /\[\[tool\.lifecycle\.lines\]\]/u);
  assert.deepEqual(notes, [
    "Skipped no-repository-fixture@2.0: PyPI does not identify a single GitHub source repository.",
    "Skipped ambiguous-tag-fixture@2.0: no unambiguous release tag resolves to a commit.",
  ]);
  assert.deepEqual(replay.unused(), []);
});
