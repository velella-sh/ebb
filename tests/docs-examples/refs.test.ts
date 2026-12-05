import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { markdownFiles } from "../../tools/docs-examples/inventory.js";

function actionRefPath(ref: string) {
  return /^[a-f0-9]{40}$/u.test(ref) ? `commits/${ref}` : `git/ref/tags/${encodeURIComponent(ref)}`;
}

function actionRefs(markdown: string) {
  return [...markdown.matchAll(/\bvelella-sh\/ebb(?:\/validate)?@([\w./-]+)/g)].map((match) => ({
    ref: match[1]!,
    line: markdown.slice(0, match.index).split("\n").length,
  }));
}

test("extracts tags and full commit pins in documentation for the root and validation Actions", () => {
  const pin = "4ac7279ff938dd8f7e63526d1bc28da02f170fb2";
  assert.deepEqual(actionRefs('uses: velella-sh/ebb@v0 # main action\nuses: "velella-sh/ebb/validate@v0.2.1"'), [
    { ref: "v0", line: 1 },
    { ref: "v0.2.1", line: 2 },
  ]);
  assert.deepEqual(actionRefs(`uses: velella-sh/ebb/validate@${pin}`), [{ ref: pin, line: 1 }]);
  assert.equal(actionRefPath(pin), `commits/${pin}`);
  assert.equal(actionRefPath("v0"), "git/ref/tags/v0");
});

const token = process.env.EBB_DOCS_GITHUB_TOKEN;
test("all documented Ebb Actions refer to existing GitHub tags or immutable commits", { skip: !token }, async () => {
  const root = process.cwd();
  const files = ["README.md", "action/README.md", "validate/README.md", ...markdownFiles(root)];
  const refs = files.flatMap((file) =>
    actionRefs(readFileSync(join(root, file), "utf8")).map((ref) => ({ ...ref, file })),
  );
  assert.ok(refs.length > 0, "expected to discover documented Action refs");
  const missing = await Promise.all(
    [...new Set(refs.map(({ ref }) => ref))].map(async (ref) => {
      const response = await fetch(`https://api.github.com/repos/velella-sh/ebb/${actionRefPath(ref)}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 404) return ref;
      assert.ok(response.ok, `GitHub API returned ${response.status} for ref ${ref}`);
      return undefined;
    }),
  );
  const errors = refs
    .filter(({ ref }) => missing.includes(ref))
    .map(({ file, line, ref }) => `${file}:${line}: missing GitHub ref ${ref}`);
  assert.deepEqual(errors, [], errors.join("\n"));
});
