import assert from "node:assert/strict";
import { test } from "node:test";
import { createArchivedActionsImporter, declaredSuccessor } from "../../tools/importers/actions-archived.js";
import { execute } from "../../tools/importers/run.js";
import { PENDING_REVIEWER } from "../../tools/importers/types.js";

test("records an archived flag, a sole owner-approved successor, and omission of an active Action", async () => {
  const importer = createArchivedActionsImporter(async () => [
    "actions-rs/toolchain",
    "actions/checkout",
    "actions/upload-release-asset",
  ]);
  const { rules } = await execute(importer, { replay: "tests/importers/recordings/actions-archived.json" });
  assert.deepEqual(
    rules.map(({ purl }) => purl),
    ["pkg:github/actions-rs/toolchain", "pkg:github/actions/upload-release-asset"],
  );
  assert.ok(rules.every((rule) => rule.event === "end-of-life" && rule.deadline === undefined));
  assert.ok(rules.every((rule) => rule.provenance.reviewer === PENDING_REVIEWER));
  assert.equal(rules[0]?.replacements, undefined);
  assert.equal(rules[0]?.noDeadline?.source, "https://api.github.com/repos/actions-rs/toolchain");
  assert.ok(rules[0]?.confidenceNote);
  assert.equal(rules[0]?.sources[1]?.url, "https://api.github.com/repos/actions-rs/toolchain");
  assert.equal(rules[1]?.replacements?.[0]?.purl, "pkg:github/softprops/action-gh-release");
  assert.equal(rules[1]?.replacements?.[0]?.kind, "successor");
});

test("treats unrelated links, later examples and multiple suggested Actions as insufficient", () => {
  assert.equal(declaredSuccessor("# Name\nAn [example](https://github.com/owner/example)."), undefined);
  assert.equal(declaredSuccessor("# Name\n\n## Usage\nPlease use `owner/example` instead."), undefined);
  assert.equal(declaredSuccessor("# Name\nUse `owner/one` or `owner/two` instead."), undefined);
  assert.equal(declaredSuccessor("# Name\nReplaced by `owner/replacement`."), "owner/replacement");
});
