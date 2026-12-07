import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  fieldList,
  imageVariantsImporter,
  importImageVariants,
  parseFields,
  readImageVariants,
} from "../../tools/importers/image-variants.js";
import type { CodenameRow } from "../../tools/importers/image-variants.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const commit = "c788a3606c4d0231711ae26d9e6de137e60d1002";
const codenames = [
  { family: "debian", version: "12", codename: "bookworm" },
  { family: "debian", version: "11.5", codename: "bullseye" },
  { family: "ubuntu", version: "24.04", codename: "noble" },
  { family: "ubuntu", version: "22.04", codename: "dup" },
  { family: "debian", version: "9", codename: "dup" },
  { family: "nodejs-lts", version: "22", codename: "jod" },
] as unknown as CodenameRow[];

const text = (body: string) => async () => `Maintainers: Someone <a@b.c> (@someone)\n\n${body}`;
const run = (name: string, body: string) => importImageVariants({ fetchText: text(body) }, name, commit, codenames);

test("parseFields handles comments, continuation lines and malformed input", () => {
  const entries = parseFields("# comment\nTags: a,\n  b\nArchitectures: amd64\n\n\nTags: c\n");
  assert.equal(entries.length, 2);
  assert.equal(entries[0]!.get("tags"), "a, b");
  assert.throws(() => parseFields("not a field"), /Invalid Docker library field/);
  assert.throws(() => parseFields("Tags: a\nTags: b"), /Repeated Docker library field/);
  assert.deepEqual(fieldList(undefined, /./), []);
  assert.throws(() => fieldList("ok, bad tag!", /^[a-z]+$/), /Invalid Docker library list/);
});

test("importImageVariants rejects bad names and malformed library files", async () => {
  await assert.rejects(run("Bad Name", ""), /official image name/);
  await assert.rejects(importImageVariants({ fetchText: text("") }, "node", "abc", codenames), /full Git SHA/);
  await assert.rejects(run("node", ""), /Missing Docker library metadata/);
  await assert.rejects(run("node", "Architectures: amd64\nDirectory: bookworm"), /Missing Tags/);
});

test("importImageVariants derives base distributions for each directory convention", async () => {
  const table = await run(
    "demo",
    [
      "Tags: debian-tag, shared-one",
      "SharedTags: shared-one, latest",
      "Architectures: amd64, arm64v8",
      "Directory: bookworm-slim",
      "",
      "Tags: alpine-tag",
      "Directory: alpine3.20",
      "",
      "Tags: ubuntu-tag",
      "Directory: slim-noble",
      "",
      "Tags: dotted-debian",
      "Directory: bullseye",
      "",
      "Tags: ambiguous",
      "Directory: dup",
      "",
      "Tags: lts",
      "Directory: jod",
      "",
      "Tags: unknown",
      "Directory: ../bookworm",
      "",
      "Tags: no-directory",
      "",
      "Tags: win-tag",
      "Architectures: windows-amd64",
      "Directory: bookworm",
      "",
      "Tags: per-arch",
      "Architectures: amd64, arm64v8",
      "amd64-Directory: bookworm",
      "arm64v8-Directory: noble",
      "",
      "Tags: split",
      "Directory: bookworm",
      "",
      "Tags: split",
      "Directory: noble",
      "",
    ].join("\n"),
  );
  const tags = Object.fromEntries(table.rows.map((row) => [row.tag, row]));
  assert.equal(tags["debian-tag"]!.baseOs.codename, "bookworm");
  assert.deepEqual(tags["debian-tag"]!.sharedTags, ["latest", "shared-one"]);
  assert.deepEqual(tags["debian-tag"]!.architectures, ["amd64", "arm64v8"]);
  assert.equal(tags["alpine-tag"]!.baseOs.family, "alpine");
  assert.equal(tags["alpine-tag"]!.baseOs.version, "3.20");
  assert.equal(tags["ubuntu-tag"]!.baseOs.family, "ubuntu");
  for (const missing of [
    "dotted-debian",
    "ambiguous",
    "lts",
    "unknown",
    "no-directory",
    "win-tag",
    "per-arch",
    "split",
  ]) {
    assert.equal(tags[missing], undefined, missing);
  }
});

test("importImageVariants reads Alpine refs, Debian and Ubuntu oci directories, drupal and mariadb", async () => {
  const alpine = await run("alpine", "Tags: 3.20\nGitFetch: refs/heads/v3.20\nDirectory: x86_64\n");
  assert.equal(alpine.rows[0]!.baseOs.version, "3.20");
  const ubuntu = await run(
    "ubuntu",
    "Tags: noble\nGitFetch: refs/tags/dist-noble-amd64-20240101-abcdef0\nDirectory: oci\n",
  );
  assert.equal(ubuntu.rows[0]!.baseOs.codename, "noble");
  const debian = await run("debian", "Tags: bookworm\nDirectory: bookworm/oci\n");
  assert.equal(debian.rows[0]!.baseOs.codename, "bookworm");
  const drupal = await run("drupal", "Tags: d\nDirectory: 10/apache-bookworm\n");
  assert.equal(drupal.rows[0]!.baseOs.codename, "bookworm");
  const mariadb = await run("mariadb", "Tags: m\nDirectory: 11.4-noble\n");
  assert.equal(mariadb.rows[0]!.baseOs.codename, "noble");
});

test("imageVariantsImporter drafts a snapshot, notes missing files and reuses verified digests", async () => {
  const requested: string[] = [];
  const context = {
    now: new Date("2026-12-07"),
    fetchText: async (url: string) => {
      requested.push(url);
      if (url.startsWith("https://api.github.com/")) return JSON.stringify({ sha: commit });
      const name = url.split("/").pop()!;
      if (name === "node") return "Maintainers: A <a@b.c>\n\nTags: 22\nDirectory: bookworm\n";
      if (name === "python") return "Maintainers: A <a@b.c>\n\nTags: 3\nDirectory: unknown-thing\n";
      throw new Error(`GET ${url} failed: HTTP 404`);
    },
  } as unknown as ImporterContext;
  const result = await imageVariantsImporter.import(context);
  assert.equal(result.table.snapshot?.commit, commit);
  assert.equal(result.table.snapshot?.accessedAt, "2026-12-07");
  assert.ok(result.notes.some((note) => /no unambiguous supported distribution/.test(note)));
  assert.ok(result.notes.some((note) => /no upstream library file/.test(note)));
  assert.ok(result.table.rows.some((row) => row.imagePurl === "pkg:docker/library/node" && row.tag === "22"));

  const failing = {
    ...context,
    fetchText: async (url: string) => {
      if (url.startsWith("https://api.github.com/")) return JSON.stringify({ sha: commit });
      throw new Error("network down");
    },
  } as unknown as ImporterContext;
  await assert.rejects(imageVariantsImporter.import(failing), /network down/);

  const badHead = {
    ...context,
    fetchText: async () => JSON.stringify({ sha: "short" }),
  } as unknown as ImporterContext;
  await assert.rejects(imageVariantsImporter.import(badHead), /full Git SHA/);
});

test("readImageVariants returns nothing for a missing table and rethrows other errors", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-image-variants-"));
  try {
    const url = pathToFileURL(`${dir}/`);
    assert.equal(await readImageVariants(url), undefined);
    await writeFile(join(dir, "image-variants.json"), "{ not json");
    await assert.rejects(readImageVariants(url), SyntaxError);
    await writeFile(join(dir, "image-variants.json"), JSON.stringify({ rows: [] }));
    assert.deepEqual(await readImageVariants(url), { rows: [] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
