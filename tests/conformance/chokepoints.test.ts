import assert from "node:assert/strict";
import test from "node:test";
import { oldLineIntroducers, type ReleaseLineState, type TreeAtDateNode } from "../../src/index.js";

const node = (name: string, version: string, ...dependencies: TreeAtDateNode[]): TreeAtDateNode => ({
  purl: `pkg:npm/${name}`,
  version,
  published: "2024-01-01",
  dependencies,
});

const state = (name: string, line: string, value: ReleaseLineState["state"]): ReleaseLineState => ({
  purl: `pkg:npm/${name}`,
  line,
  state: value,
  date: "2024-01-01",
  url: `https://www.npmjs.com/package/${name}`,
  observed: "2026-12-26",
});

const step = (name: string, version: string) => ({ purl: `pkg:npm/${name}`, version });

test("a shared old release is listed under every parent with its shortest path", () => {
  const which = node("which", "2.0.2");
  const spawn = node("cross-spawn", "7.0.3", which);
  const root = node(
    "app",
    "1.0.0",
    node("a", "1.0.0", node("b", "1.0.0", spawn)),
    spawn,
    node("direct", "3.0.0", which),
  );
  const result = oldLineIntroducers(root, [state("which", "2", "superseded"), state("cross-spawn", "7", "active")]);
  assert.deepEqual(
    result.map(({ purl, line, introduces }) => [purl, line, introduces.map((entry) => entry.path)]),
    [
      ["pkg:npm/cross-spawn", "7", [[step("app", "1.0.0"), step("cross-spawn", "7.0.3"), step("which", "2.0.2")]]],
      ["pkg:npm/direct", "3", [[step("app", "1.0.0"), step("direct", "3.0.0"), step("which", "2.0.2")]]],
    ],
  );
});

test("a package that repeats on its own path is attributed once and the root is never listed", () => {
  // The resolver cuts a cycle at a repeated release, so a cycle reaches the tree as nested versions.
  const root = node("a", "1.0.0", node("b", "1.0.0", node("a", "0.2.0", node("b", "1.0.0"))));
  const rows = [state("a", "0.2", "quiet"), state("a", "1", "quiet"), state("b", "1", "quiet")];
  assert.deepEqual(
    oldLineIntroducers(root, rows).map(({ purl, line, introduces }) => [
      purl,
      line,
      introduces.map(({ purl, version, state: value, path }) => [purl, version, value, path.length]),
    ]),
    [
      ["pkg:npm/a", "0.2", [["pkg:npm/b", "1.0.0", "quiet", 4]]],
      ["pkg:npm/a", "1", [["pkg:npm/b", "1.0.0", "quiet", 2]]],
      ["pkg:npm/b", "1", [["pkg:npm/a", "0.2.0", "quiet", 3]]],
    ],
  );
});

test("active and undated lines are not old", () => {
  const root = node("app", "1.0.0", node("a", "1.0.0"), node("b", "1.0.0"));
  assert.deepEqual(oldLineIntroducers(root, [state("a", "1", "active")]), []);
});

test("the path to a release goes through its shortest occurrence, expanded or repeated", () => {
  const leaf = node("leaf", "1.0.0");
  const shared = node("shared", "1.0.0", leaf);
  const root = node("root", "1.0.0", node("a", "1.0.0", node("b", "1.0.0", shared)), {
    ...node("shared", "1.0.0"),
    repeated: true,
  });
  const [introducer] = oldLineIntroducers(root, [state("leaf", "1", "quiet")]);
  assert.deepEqual(
    introducer?.introduces[0]?.path.map((step) => step.purl),
    ["pkg:npm/root", "pkg:npm/shared", "pkg:npm/leaf"],
  );
});
