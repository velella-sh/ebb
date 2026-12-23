import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assemble, buildRegistries, isSharded, writeRegistry } from "../../tools/build/registry-shards.js";

const header = { schemaVersion: "ebb.registry.v2", ecosystem: "npm" };
const rule = (id: string, title = id) => ({ id, ecosystem: "npm", title });
const text = (value: object) => `${JSON.stringify({ ...header, ...value }, null, 2)}\n`;

test("sharded registries keep corrections in their part and append new rows to the last one", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ebb-shards-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const shards = join(root, "registry/shards/npm");
  await mkdir(shards, { recursive: true });
  await writeFile(
    join(shards, "01-first.json"),
    text({
      rules: [rule("npm.a.one")],
      unmaintained: [{ purl: "pkg:npm/a" }],
      supportContext: { claims: [{ id: "npm.a.claim" }] },
    }),
  );
  await writeFile(join(shards, "02-second.json"), text({ rules: [rule("npm.b.one")] }));

  buildRegistries(root);
  const path = join(root, "registry/npm.json");
  assert.ok(isSharded(path));
  assert.equal(JSON.parse(await readFile(path, "utf8")).rules.length, 2);

  const updated = text({
    rules: [rule("npm.a.one", "corrected"), rule("npm.b.one"), rule("npm.c.one")],
    unmaintained: [{ purl: "pkg:npm/a" }, { purl: "pkg:npm/c" }],
    runtimeSupport: [{ purl: "pkg:npm/b" }],
    supportContext: { claims: [{ id: "npm.a.claim" }, { id: "npm.b.claim" }] },
  });
  writeRegistry(path, updated);
  assert.equal(JSON.parse(await readFile(join(shards, "01-first.json"), "utf8")).rules[0].title, "corrected");
  assert.equal(JSON.parse(await readFile(join(shards, "02-second.json"), "utf8")).rules.at(-1).id, "npm.c.one");

  assert.throws(() => writeRegistry(path, text({ rules: [rule("npm.b.one"), rule("npm.a.one")] })), /reorder/u);
  assert.throws(() => assemble("npm", new Map()), /Empty shard directory/u);
  assert.throws(() => assemble("pypi", new Map([["a", updated]])), /Inconsistent registry header/u);
  const twice = text({ rules: [rule("npm.a.one"), rule("npm.a.one")] });
  assert.throws(() => assemble("npm", new Map([["a", twice]])), /duplicate rule/u);
  await writeFile(join(shards, "notes.txt"), "");
  assert.throws(() => buildRegistries(root), /Invalid shard path/u);
});
