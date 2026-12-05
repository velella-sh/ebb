import assert from "node:assert/strict";
import { test } from "node:test";
import { rankGoModules, refreshGoSelection } from "../../tools/importers/selection/go-top.js";

test("ranks distinct repository requirements, including indirect and ignoring replace", () => {
  const selection = rankGoModules(
    [
      {
        repository: "a/a",
        branch: "main",
        body: 'module example.com/a\nrequire (\n "example.com/two" v1.2.0 // indirect\n example.com/one v1.0.0\n)\nreplace example.com/one => example.com/fork v1.0.0\n',
      },
      { repository: "b/b", branch: "dev", body: "module example.com/b\r\nrequire example.com/two v1.3.0\r\n" },
      { repository: "c/c", branch: "main" },
    ],
    "2026-12-05",
  );
  assert.deepEqual(selection.modules, [
    { module: "example.com/two", repositories: 2 },
    { module: "example.com/one", repositories: 1 },
  ]);
  assert.equal(selection.search.rootManifests, 2);
  assert.equal(selection.search.complete, false);
  assert.equal(selection.retractionEvent, "deprecated");
  assert.match(selection.repositories[0]!.sha256!, /^[a-f0-9]{64}$/);
  assert.equal(selection.repositories[2]!.sha256, undefined);
});

test("selection refresh rejects non-public search results before fetching manifests", async () => {
  let requests = 0;
  const fixture: typeof fetch = async (input) => {
    requests++;
    const url = new URL(String(input));
    assert.equal(url.origin, "https://api.github.com");
    assert.equal(url.searchParams.get("q"), "language:go is:public");
    return Response.json({
      incomplete_results: false,
      items: Array.from({ length: 100 }, (_, index) => ({
        full_name: `example/repo-${index}`,
        default_branch: "main",
        private: index === 0,
      })),
    });
  };
  await assert.rejects(refreshGoSelection("test-token", fixture, "2026-12-05"), /non-public result/);
  assert.equal(requests, 1);
});
