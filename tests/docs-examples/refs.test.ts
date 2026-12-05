import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { markdownFiles } from "../../tools/docs-examples/inventory.js";

function actionRefs(markdown: string) {
  return [...markdown.matchAll(/\bvelella-sh\/ebb(?:\/validate)?@([\w./-]+)/g)].map((match) => ({
    tag: match[1]!,
    line: markdown.slice(0, match.index).split("\n").length,
  }));
}

test("extracts tags in documentation for the root and validation Actions", () => {
  assert.deepEqual(actionRefs('uses: velella-sh/ebb@v0 # main action\nuses: "velella-sh/ebb/validate@v0.2.1"'), [
    { tag: "v0", line: 1 },
    { tag: "v0.2.1", line: 2 },
  ]);
});

const token = process.env.EBB_DOCS_GITHUB_TOKEN;
test("all documented Ebb Actions refer to existing GitHub tags", { skip: !token }, async () => {
  const root = process.cwd();
  const files = ["README.md", "action/README.md", "validate/README.md", ...markdownFiles(root)];
  const refs = files.flatMap((file) =>
    actionRefs(readFileSync(join(root, file), "utf8")).map((ref) => ({ ...ref, file })),
  );
  assert.ok(refs.length > 0, "expected to discover documented Action refs");
  const tags = await Promise.all(
    [...new Set(refs.map((ref) => ref.tag))].map(async (tag) => {
      const response = await fetch(
        `https://api.github.com/repos/velella-sh/ebb/git/ref/tags/${encodeURIComponent(tag)}`,
        {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (response.status === 404) return tag;
      assert.ok(response.ok, `GitHub API returned ${response.status} for tag ${tag}`);
      return undefined;
    }),
  );
  const errors = refs
    .filter(({ tag }) => tags.includes(tag))
    .map(({ file, line, tag }) => `${file}:${line}: missing GitHub tag ${tag}`);
  assert.deepEqual(errors, [], errors.join("\n"));
});
