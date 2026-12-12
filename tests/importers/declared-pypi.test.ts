import assert from "node:assert/strict";
import { test } from "node:test";
import { readPyPiDeclarationSources } from "../../tools/importers/declared.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { liveContext } from "../../tools/importers/run.js";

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
  // The repository lookup belongs to the validation gates, which this reader does not run.
  assert.deepEqual(
    replay.unused().map(({ url }) => url),
    ["https://api.github.com/repos/example-org/declared-fixture"],
  );
});

test("follows a renamed repository's GitHub tag lookup and skips genuinely absent tags", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (input: string | URL, options: RequestInit) => {
    const url = new URL(input);
    const authorization = new Headers(options.headers).get("authorization");
    if (url.hostname === "pypi.org") {
      assert.equal(options.redirect, "error");
      assert.equal(authorization, null);
      return Response.json({
        info: {
          name: "fixture",
          version: "2.0",
          project_urls: { Source: "https://github.com/example-org/original-name" },
        },
      });
    }
    assert.equal(authorization, "Bearer fixture-token");
    if (url.pathname.startsWith("/repos/")) {
      assert.equal(options.redirect, "manual");
      return Response.redirect(
        `https://api.github.com${url.pathname.replace("/repos/example-org/original-name", "/repositories/123")}`,
        301,
      );
    }
    assert.equal(url.origin, "https://api.github.com");
    assert.equal(options.redirect, "error");
    return new Response(null, { status: 404 });
  });
  const result = await readPyPiDeclarationSources(liveContext(undefined, undefined, "fixture-token"), [
    { ecosystem: "pypi", name: "fixture" },
  ]);
  assert.deepEqual(result.releases, []);
  assert.deepEqual(result.notes, ["Skipped fixture@2.0: no unambiguous release tag resolves to a commit."]);
  assert.equal(mock.mock.callCount(), 5);
});

test("rejects permanent redirects to a different origin", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (input: string, options: RequestInit) => {
    assert.equal(new URL(input).origin, "https://api.github.com");
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer fixture-token");
    return Response.redirect("https://example.com/tag", 308);
  });
  await assert.rejects(
    liveContext(undefined, undefined, "fixture-token").fetchText(
      "https://api.github.com/repos/example-org/fixture/git/ref/tags/v2.0",
      {
        redirect: "same-origin",
      },
    ),
    /HTTP 308/u,
  );
  assert.equal(mock.mock.callCount(), 1);
});

test("does not attach the GitHub token to raw declarations", async (t) => {
  t.mock.method(globalThis, "fetch", async (_input: string, options: RequestInit) => {
    assert.equal(new Headers(options.headers).get("authorization"), null);
    return new Response("{}");
  });
  const result = await liveContext(undefined, undefined, "fixture-token").fetchText(
    "https://raw.githubusercontent.com/example-org/fixture/commit/lifecycle.json",
    { redirect: "error" },
  );
  assert.equal(result, "{}");
});
