import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { withConsumer } from "../../tools/docs-examples/consumer.js";
import { parseBlocks } from "../../tools/docs-examples/inventory.js";
import { runLibrary } from "../../tools/docs-examples/run-library.js";
import { packageTarball } from "../package-tarball.js";

const file = join("docs", "migrations.md");
const guide = readFileSync(file, "utf8");
const cases = [
  {
    input: "pkg:npm/inflight@1.0.6",
    targets: [["pkg:npm/lru-cache", "successor", undefined]],
    source: "https://registry.npmjs.org/inflight",
  },
  {
    input: "pkg:npm/uuid@8.3.2",
    targets: [
      ["pkg:npm/uuid", "upgrade", "vers:npm/>=12.0.0"],
      ["pkg:npm/uuid", "upgrade", "vers:npm/>=11.0.0|<12.0.0-0"],
    ],
    source: "https://registry.npmjs.org/uuid/10.0.0",
  },
];

test("migration guides exercise the installed replacement command and runnable examples", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ebb-migrations-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const tarball = packageTarball(process.cwd(), cwd);
  withConsumer(process.cwd(), undefined, verifyGuide, tarball);
});

function verifyGuide(cwd: string) {
  const bin = join(cwd, "node_modules/@velella/ebb/dist/src/bin.js");
  const examples = runLibrary(parseBlocks(file, guide), cwd);
  assert.equal(examples.length, cases.length);
  for (const example of examples) assert.equal(example.status, "run", example.detail);
  const sections = guide.split("\n## ").slice(1);
  assert.equal(sections.length, cases.length);
  for (const [index, fixture] of cases.entries()) {
    const section = sections[index]!;
    const [shell, example] = parseBlocks(file, section);
    assert.equal(shell?.kind, "shell command");
    assert.equal(example?.kind, "library code");
    const [command, ...args] = shell.code.split(" ");
    assert.deepEqual([command, ...args], ["ebb", "replacement", fixture.input, "--json"]);
    const result = JSON.parse(execFileSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" }));
    assert.equal(result.purl + "@" + result.version, fixture.input);
    assert.deepEqual(
      result.replacements.map((item: { purl: string; kind: string; vers?: string }) => [
        item.purl,
        item.kind,
        item.vers,
      ]),
      fixture.targets,
    );
    assert.ok(section.includes("](" + fixture.source + ")"));
    for (const [target] of fixture.targets) assert.ok(section.includes("`" + target + "`"));
  }
}
