import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inventoryDocs, renderDocsInventory } from "../tools/docs/docs-inventory.js";

test("the inventory records routes, inbound links, generated sections and potential overlap", () => {
  const root = mkdtempSync(join(tmpdir(), "ebb-docs-inventory-"));
  const docs = join(root, "docs");
  mkdirSync(join(docs, "_data"), { recursive: true });
  mkdirSync(join(docs, "_templates"));
  mkdirSync(join(docs, ".mizzen"));
  try {
    writeFileSync(
      join(docs, "_data/navigation.yml"),
      "main:\n  - title: Guides\n    children: [{title: First, url: /first/}]\n",
    );
    writeFileSync(
      join(docs, "FIRST.md"),
      "---\npermalink: /first/\n---\n# First\n\n## Install\n\n## Check\n\nSee also [second](/second/).\n",
    );
    writeFileSync(
      join(docs, "second.md"),
      "# Second\n\n## Install\n\n## Check\n\nSee also [first](FIRST.md).\n\n<!-- coverage:begin -->\n",
    );
    writeFileSync(join(docs, "_templates/record.md"), "# {title}\n");
    writeFileSync(join(docs, ".mizzen/generated.md"), "# Ignored generated output\n");
    writeFileSync(join(docs, "draft.md"), "---\npublished: false\n---\n# Draft\n");
    const result = inventoryDocs(root);
    assert.deepEqual(
      result.pages.map(({ path, permalink }) => [path, permalink]),
      [
        ["FIRST.md", "/first/"],
        ["_templates/record.md", null],
        ["draft.md", null],
        ["second.md", "/second/"],
      ],
    );
    const first = result.pages[0]!;
    const second = result.pages.at(-1)!;
    assert.equal(first.group, "Guides");
    assert.deepEqual(first.inbound, ["second.md"]);
    assert.deepEqual(first.headings, ["First", "Install", "Check"]);
    assert.ok(first.words > 3);
    assert.equal(second.generated, true);
    assert.deepEqual(second.inbound, ["FIRST.md"]);
    assert.deepEqual(result.candidates, ["FIRST.md and second.md (install, check)"]);
    assert.match(renderDocsInventory(result), /\| FIRST\.md \| \/first\/ \| Guides \| second\.md \|/u);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
