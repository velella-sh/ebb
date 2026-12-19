import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { mock, test } from "node:test";
import { importerManifest } from "../../tools/importers/manifest.js";
import { replayFixture } from "./replay-fixtures.js";

// SHA-256 of the complete, formatted CLI draft bytes including reviewed template updates.
const expected = JSON.parse(await readFile("tests/importers/recordings/kit/expected-sha256.json", "utf8")) as Record<
  string,
  string
>;
const attemptedNetwork = mock.method(globalThis, "fetch", async () => {
  throw new Error("Importer replay may not access the network.");
});

test("expected drafts cover every importer", () => {
  assert.deepEqual(Object.keys(expected).sort(), importerManifest.map(({ id }) => id).sort());
});

for (const { id, importer } of importerManifest) {
  test(`${id} reproduces the recorded baseline draft bytes offline`, async () => {
    const { drafts } = await replayFixture(importer);
    const bytes = `${JSON.stringify(drafts, null, 2)}\n`;
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected[id]);
    assert.equal(attemptedNetwork.mock.callCount(), 0);
  });
}
