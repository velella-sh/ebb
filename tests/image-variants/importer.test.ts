import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  importImageVariants,
  type CodenameRow,
  fieldList,
  imageVariantsImporter,
  parseFields,
  readImageVariants,
} from "../../tools/importers/image-variants.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type ImporterContext } from "../../tools/importers/types.js";

const commit = "c788a3606c4d0231711ae26d9e6de137e60d1002";
const raw = `https://raw.githubusercontent.com/docker-library/official-images/${commit}/library`;
const hashes = {
  node: "5f981709b00cbbf582aca667d615b762bc0cdc79a80a630f3a27ba8211a84c58",
  python: "c56ab44471f12ddff1ee38203358f448b90bcbeca3aec64bd7b595f1d11dd265",
  postgres: "3636bbe1f13be70c9aa9a5600dd34126309a789037d01ca9492b3ebf7b990a1d",
};
const codenames = JSON.parse(await readFile("registry/tables/codenames.json", "utf8")) as { rows: CodenameRow[] };

async function readFixture(name: keyof typeof hashes) {
  const bytes = await readFile(`tests/fixtures/official-images/${name}`);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hashes[name]);
  return importImageVariants(
    { fetchText: async (url) => (assert.equal(url, `${raw}/${name}`), bytes.toString("utf8")) },
    name,
    commit,
    codenames.rows,
  );
}

test("pinned official Node, Python and Postgres library files provide exact known tag rows", async () => {
  const [node, python, postgres] = await Promise.all([
    readFixture("node"),
    readFixture("python"),
    readFixture("postgres"),
  ]);
  const schema = JSON.parse(await readFile("schemas/image-variants.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true, strict: true }).compile(schema);
  const docs = await readFile("docs/formats/image-variants.v1.md", "utf8");
  const imageExample = JSON.parse(/```json\n([\s\S]+?)\n```/.exec(docs)![1]!);
  for (const data of [node, python, postgres, imageExample]) {
    assert.ok(validate(data), JSON.stringify(validate.errors));
  }
  assert.ok(!validate({ schemaVersion: node.schemaVersion, rows: [{ ...node.rows[0], deadline: "2028-01-01" }] }));
  const row = node.rows[0]!;
  assert.ok(!validate({ ...node, rows: [{ ...row, baseOs: { ...row.baseOs, purl: "pkg:generic/ubuntu" } }] }));
  for (const data of [node, python, postgres]) {
    assert.deepEqual(
      data.rows.map((row) => row.tag),
      [...new Set(data.rows.map((row) => row.tag))].sort(),
    );
    assert.ok(data.rows.every((row) => row.source.commit === commit));
  }
  assert.deepEqual(imageExample.rows, [
    node.rows.find((row) => row.tag === "22"),
    python.rows.find((row) => row.tag === "3.12-slim-bookworm"),
    postgres.rows.find((row) => row.tag === "17-alpine3.23"),
  ]);
  const known = (data: typeof node, tag: string) => data.rows.find((row) => row.tag === tag);
  assert.equal(known(node, "22")?.baseOs.version, "12");
  assert.equal(known(node, "lts")?.baseOs.codename, "trixie");
  assert.equal(known(node, "22-bookworm-slim")?.baseOs.codename, "bookworm");
  assert.equal(known(python, "3.15-trixie")?.sharedTags.includes("latest"), true);
  assert.equal(known(python, "latest"), undefined, "the shared tag includes unsupported Windows directories");
  assert.equal(known(node, "fake-bookworm"), undefined);
  assert.equal(known(postgres, "17-alpine3.23")?.baseOs.purl, "pkg:generic/alpine");
});

test("an alias resolves only if every upstream stanza and architecture points to the same OS", async () => {
  // Grammar regression input. Authoritative tag evidence comes from the pinned files above.
  const data = await importImageVariants(
    {
      fetchText: async () =>
        `Maintainers: test\nDirectory: bookworm\n\nTags: a\nSharedTags: common, mixed\n\nTags: b\nSharedTags: common\nArchitectures: arm64v8\n\nTags: c\nSharedTags: mixed\nArchitectures: amd64, arm64v8\narm64v8-Directory: noble\n`,
    },
    "fixture",
    commit,
    codenames.rows,
  );
  assert.deepEqual(
    data.rows.map((row) => row.tag),
    ["a", "b", "common"],
  );
  assert.deepEqual(data.rows.find((row) => row.tag === "common")?.architectures, ["amd64", "arm64v8"]);
  await assert.rejects(
    importImageVariants(
      { fetchText: async () => assert.fail("invalid source fetched") },
      "../bad",
      commit,
      codenames.rows,
    ),
    /official image name and full Git SHA/,
  );
});

test("historical Debian base lines outside the image-variants schema remain unmapped", async () => {
  const data = await importImageVariants(
    { fetchText: async () => "Maintainers: test\n\nTags: archived\nDirectory: sarge\n" },
    "fixture",
    commit,
    codenames.rows,
  );
  assert.deepEqual(data.rows, []);
});

const fixtureCodenames = [
  { family: "debian", version: "12", codename: "bookworm" },
  { family: "debian", version: "11.5", codename: "bullseye" },
  { family: "ubuntu", version: "24.04", codename: "noble" },
  { family: "ubuntu", version: "22.04", codename: "dup" },
  { family: "debian", version: "9", codename: "dup" },
  { family: "nodejs-lts", version: "22", codename: "jod" },
] as unknown as CodenameRow[];

const text = (body: string) => async () => `Maintainers: Someone <a@b.c> (@someone)\n\n${body}`;
const run = (name: string, body: string) =>
  importImageVariants({ fetchText: text(body) }, name, commit, fixtureCodenames);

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
  await assert.rejects(importImageVariants({ fetchText: text("") }, "node", "abc", fixtureCodenames), /full Git SHA/);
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
