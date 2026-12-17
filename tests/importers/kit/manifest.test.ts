import assert from "node:assert/strict";
import { glob, readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";
import { importers } from "../../../tools/importers/index.js";
import { importerManifest, manifestFreshness } from "../../../tools/importers/manifest.js";

test("manifest generates the registered importers and the committed freshness targets", async () => {
  assert.deepEqual(
    importerManifest.map(({ importer }) => importer),
    importers,
  );
  const ids = importerManifest.map(({ id }) => id).sort();
  assert.deepEqual(ids, Object.keys(manifestFreshness().maxAgeDays));
  assert.equal(
    await readFile("tools/importers/freshness.json", "utf8"),
    `${JSON.stringify(manifestFreshness(), null, 2)}\n`,
  );
  for (const entry of importerManifest) {
    assert.ok(entry.candidateSource && entry.requestCap > 0, entry.id);
    await readFile(entry.registryFile);
  }
});

test("only the HTTP kit accesses fetch under tools/importers", async () => {
  for await (const path of glob("tools/importers/**/*.ts")) {
    if (path === "tools/importers/kit/http.ts") continue;
    const file = ts.createSourceFile(path, await readFile(path, "utf8"), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      if (ts.isIdentifier(node) && node.text === "fetch") {
        assert.ok(ts.isTypeQueryNode(node.parent), `${path} references fetch outside the kit`);
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
});
