import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readNpmDeclarationSources,
  readNpmDeclarations,
  readPyPiDeclarationSources,
} from "../../tools/importers/declared.js";
import { ImporterError } from "../../tools/importers/types.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const sha = "a".repeat(40);
const other = "b".repeat(40);

/** Routes URLs to canned bodies. Missing routes answer HTTP 404 like the live services. */
function context(routes: Record<string, string | Error>): ImporterContext {
  return {
    now: new Date("2026-12-07"),
    fetchText: async (url: string) => {
      const route = routes[url];
      if (route instanceof Error) throw route;
      if (route === undefined) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      return route;
    },
  } as unknown as ImporterContext;
}

const npm = (name: string) => `https://registry.npmjs.org/${name}/latest`;
const raw = (repo: string, commit: string, path: string) =>
  `https://raw.githubusercontent.com/${repo}/${commit}/${path}`;
const candidates = (...names: string[]) => names.map((name) => ({ ecosystem: "npm" as const, name }));

test("readNpmDeclarations reads inline objects and commit-pinned relative files", async () => {
  const repo = { url: "git+https://github.com/o/r.git", directory: "pkgs/a/" };
  const result = await readNpmDeclarations(
    context({
      [npm("inline")]: JSON.stringify({ name: "inline", version: "1.0.0", lifecycle: { a: 1 } }),
      [npm("none")]: JSON.stringify({ name: "none", version: "1.0.0" }),
      [npm("bad-type")]: JSON.stringify({ name: "bad-type", version: "1.0.0", lifecycle: 5 }),
      [npm("unpinned")]: JSON.stringify({ name: "unpinned", version: "1.0.0", lifecycle: "life.json" }),
      [npm("pinned")]: JSON.stringify({
        name: "pinned",
        version: "1.0.0",
        lifecycle: "./life.json",
        gitHead: sha.toUpperCase(),
        repository: repo,
      }),
      [npm("missing-file")]: JSON.stringify({
        name: "missing-file",
        version: "1.0.0",
        lifecycle: "gone.json",
        gitHead: sha,
        repository: "github:o/r",
      }),
      [npm("not-object")]: JSON.stringify({
        name: "not-object",
        version: "1.0.0",
        lifecycle: "list.json",
        gitHead: sha,
        repository: "github:o/r",
      }),
      [npm("gone")]: new ImporterError("HTTP 404"),
      [raw("o/r", sha, "pkgs/a/life.json")]: JSON.stringify({ deprecated: true }),
      [raw("o/r", sha, "list.json")]: "[1]",
    }),
    [
      ...candidates("inline", "none", "bad-type", "unpinned", "pinned", "missing-file", "not-object", "gone", "!bad"),
      { ecosystem: "pypi", name: "ignored" },
    ],
  );
  assert.deepEqual(
    result.declarations.map((entry) => entry.package),
    ["inline", "pinned"],
  );
  assert.equal(result.declarations[1]!.commit, sha);
  assert.deepEqual(result.declarations[1]!.declaration, { deprecated: true });
  assert.equal(result.notes.length, 6);
  assert.match(result.notes.join("\n"), /invalid npm package name/);
  assert.match(result.notes.join("\n"), /not found in the npm registry/);
  assert.match(result.notes.join("\n"), /must be an object or a relative JSON path/);
  assert.match(result.notes.join("\n"), /cannot pin the declaration/);
  assert.match(result.notes.join("\n"), /unavailable at published commit/);
  assert.match(result.notes.join("\n"), /must contain a JSON object/);
});

test("readNpmDeclarations rejects invalid manifests and propagates other failures", async () => {
  await assert.rejects(
    readNpmDeclarations(context({ [npm("x")]: JSON.stringify({ name: "y", version: "1.0.0" }) }), candidates("x")),
    /Invalid latest npm manifest/,
  );
  await assert.rejects(
    readNpmDeclarations(context({ [npm("x")]: JSON.stringify({ name: "x", version: "latest" }) }), candidates("x")),
    /Invalid latest npm manifest/,
  );
  await assert.rejects(readNpmDeclarations(context({ [npm("x")]: new Error("boom") }), candidates("x")), /boom/);
});

test("readNpmDeclarations refuses unsafe paths and repositories", async () => {
  const manifest = (extra: object) =>
    JSON.stringify({ name: "x", version: "1.0.0", gitHead: sha, repository: "github:o/r", ...extra });
  for (const extra of [
    { lifecycle: "../x.json" },
    { lifecycle: "a/%2e/x.json" },
    { lifecycle: "a.txt" },
    { lifecycle: "x.json", repository: "https://gitlab.com/o/r" },
    { lifecycle: "x.json", repository: { url: "github:o/r", directory: "../up" } },
    { lifecycle: "x.json", repository: { url: "github:o/r", directory: 4 } },
    { lifecycle: "x.json", gitHead: "short" },
  ]) {
    const result = await readNpmDeclarations(context({ [npm("x")]: manifest(extra) }), candidates("x"));
    assert.deepEqual(result.declarations, [], JSON.stringify(extra));
    assert.match(result.notes[0]!, /cannot pin/);
  }
});

test("readNpmDeclarationSources collects lifecycle.json, package.json and referenced files", async () => {
  const manifest = (name: string, extra: object = {}) =>
    JSON.stringify({
      name,
      version: "1.0.0",
      gitHead: sha,
      repository: { url: "github:o/r", directory: "pkg" },
      ...extra,
    });
  const result = await readNpmDeclarationSources(
    context({
      [npm("full")]: manifest("full", { lifecycle: "x.json" }),
      [raw("o/r", sha, "lifecycle.json")]: "{}",
      [raw("o/r", sha, "pkg/package.json")]: JSON.stringify({ lifecycle: "ref/life.json" }),
      [raw("o/r", sha, "pkg/ref/life.json")]: "{}",
      [raw("o/r", sha, "reviewed.json")]: "{}",
      [npm("nopkg")]: manifest("nopkg", { lifecycle: "x.json", repository: "github:o/empty" }),
      [npm("nolocation")]: JSON.stringify({ name: "nolocation", version: "1.0.0", lifecycle: "x.json" }),
      [npm("quiet")]: JSON.stringify({ name: "quiet", version: "1.0.0" }),
      [npm("badreview")]: manifest("badreview"),
      [npm("missingreview")]: manifest("missingreview"),
      [npm("onlylifecycle")]: manifest("onlylifecycle", { repository: "github:o/empty" }),
    }),
    [
      { ecosystem: "npm", name: "full", declarationPath: "reviewed.json" },
      { ecosystem: "npm", name: "nopkg" },
      { ecosystem: "npm", name: "nolocation" },
      { ecosystem: "npm", name: "quiet" },
      { ecosystem: "npm", name: "gone" },
      { ecosystem: "pypi", name: "ignored" },
      { ecosystem: "npm", name: "badreview", declarationPath: "x.txt" },
      { ecosystem: "npm", name: "missingreview", declarationPath: "nope.json" },
      { ecosystem: "npm", name: "onlylifecycle" },
    ],
  );
  assert.deepEqual(
    result.releases.map((release) => [release.name, release.sources.map((source) => source.path)]),
    [["full", ["lifecycle.json", "pkg/package.json", "pkg/ref/life.json", "reviewed.json"]]],
  );
  assert.match(result.notes.join("\n"), /package\.json could not be pinned/);
  assert.match(result.notes.join("\n"), /no pinned GitHub source commit/);
  assert.match(result.notes.join("\n"), /reviewed JSON declaration path is invalid or missing/);
  assert.match(result.notes.join("\n"), /not found in the npm registry/);
});

const pypi = (name: string) => `https://pypi.org/pypi/${name}/json`;
const ref = (repo: string, tag: string) => `https://api.github.com/repos/${repo}/git/ref/tags/${tag}`;
const tagObject = (repo: string, id: string) => `https://api.github.com/repos/${repo}/git/tags/${id}`;
const project = (
  name: string,
  version = "1.0.0",
  urls: Record<string, string> = { Source: "https://github.com/O/R" },
) => JSON.stringify({ info: { name, version, project_urls: urls } });
const lightweight = (tag: string, commit: string) =>
  JSON.stringify({ ref: `refs/tags/${tag}`, object: { type: "commit", sha: commit } });
const pypiCandidate = (name: string, declarationPath?: string) => ({
  ecosystem: "pypi" as const,
  name,
  ...(declarationPath === undefined ? {} : { declarationPath }),
});

test("readPyPiDeclarationSources resolves release tags and collects declaration files", async () => {
  const result = await readPyPiDeclarationSources(
    context({
      [pypi("good")]: project("Good"),
      [ref("o/r", "1.0.0")]: lightweight("1.0.0", sha),
      [raw("o/r", sha, "pyproject.toml")]: "[project]",
      [raw("o/r", sha, "conf/life.json")]: "{}",
      [pypi("annotated")]: project("annotated", "2.0.0", { "Source-Code": "https://github.com/o/a" }),
      [ref("o/a", "v2.0.0")]: JSON.stringify({
        ref: "refs/tags/v2.0.0",
        object: { type: "tag", sha: other },
      }),
      [tagObject("o/a", other)]: JSON.stringify({ sha: other, object: { type: "commit", sha } }),
      [raw("o/a", sha, "lifecycle.json")]: "{}",
    }),
    [pypiCandidate("good", "conf/life.json"), pypiCandidate("annotated")],
  );
  assert.deepEqual(
    result.releases.map((release) => [release.name, release.commit, release.sources.map((source) => source.form)]),
    [
      ["good", sha, ["pyproject.toml", "lifecycle.json"]],
      ["annotated", sha, ["lifecycle.json"]],
    ],
  );
  assert.deepEqual(result.notes, []);
});

test("readPyPiDeclarationSources skips ambiguous, missing and invalid inputs", async () => {
  const result = await readPyPiDeclarationSources(
    context({
      [pypi("nosource")]: project("nosource", "1.0.0", { Docs: "https://example.com" }),
      [pypi("twosource")]: project("twosource", "1.0.0", {
        Source: "https://github.com/o/a",
        Repository: "https://github.com/o/b",
      }),
      [pypi("badpath")]: project("badpath"),
      [pypi("notag")]: project("notag"),
      [pypi("conflict")]: project("conflict"),
      [ref("o/r", "1.0.0")]: lightweight("1.0.0", sha),
      [ref("o/r", "v1.0.0")]: lightweight("v1.0.0", other),
      [pypi("nofile")]: project("nofile", "3.0.0", { Source: "https://github.com/o/f" }),
      [ref("o/f", "3.0.0")]: lightweight("3.0.0", sha),
      [pypi("empty")]: project("empty", "3.0.0", { Source: "https://github.com/o/e" }),
      [ref("o/e", "3.0.0")]: lightweight("3.0.0", sha),
    }),
    [
      pypiCandidate("!!"),
      pypiCandidate("missing"),
      pypiCandidate("nosource"),
      pypiCandidate("twosource"),
      pypiCandidate("badpath", "notes.txt"),
      pypiCandidate("notag"),
      pypiCandidate("conflict"),
      pypiCandidate("nofile", "life.json"),
      pypiCandidate("empty"),
      { ecosystem: "npm", name: "ignored" },
    ],
  );
  // A release that publishes no declaration is still reported, so its absence can be recorded.
  assert.deepEqual(
    result.releases.map(({ name, sources }) => [name, sources.length]),
    [["empty", 0]],
  );
  const notes = result.notes.join("\n");
  for (const pattern of [
    /invalid PyPI project name/,
    /not found in the PyPI registry/,
    /does not identify a single GitHub source repository/,
    /invalid reviewed declaration path/,
    /no unambiguous release tag/,
    /reviewed declaration path is missing/,
  ]) {
    assert.match(notes, pattern);
  }
});

test("readPyPiDeclarationSources rejects bad metadata and unexpected tag responses", async () => {
  const run = (routes: Record<string, string>) => readPyPiDeclarationSources(context(routes), [pypiCandidate("x")]);
  await assert.rejects(run({ [pypi("x")]: project("y") }), /Invalid latest PyPI metadata/);
  await assert.rejects(run({ [pypi("x")]: project("x", "not a version") }), /Invalid latest PyPI metadata/);
  await assert.rejects(run({ [pypi("x")]: "[]" }), /Invalid latest PyPI metadata/);
  await assert.rejects(run({ [pypi("x")]: project("x", " 1.0 ") }), /Invalid latest PyPI metadata/);

  const base = { [pypi("x")]: project("x") };
  await assert.rejects(
    run({ ...base, [ref("o/r", "1.0.0")]: JSON.stringify({ ref: "refs/tags/other" }) }),
    /unexpected reference/,
  );
  const tagged = (object: unknown) => JSON.stringify({ ref: "refs/tags/1.0.0", object });
  await assert.rejects(run({ ...base, [ref("o/r", "1.0.0")]: tagged({ type: "blob", sha }) }), /did not resolve/);
  await assert.rejects(run({ ...base, [ref("o/r", "1.0.0")]: tagged({ type: "tag", sha }) }), /did not resolve/);
  await assert.rejects(
    run({
      ...base,
      [ref("o/r", "1.0.0")]: tagged({ type: "tag", sha }),
      [tagObject("o/r", sha)]: JSON.stringify({ sha: other }),
    }),
    /did not resolve/,
  );
  await assert.rejects(
    run({
      ...base,
      [ref("o/r", "1.0.0")]: tagged({ type: "tag", sha }),
      [tagObject("o/r", sha)]: JSON.stringify({ sha, object: { type: "tag", sha } }),
    }),
    /did not resolve/,
  );
});
