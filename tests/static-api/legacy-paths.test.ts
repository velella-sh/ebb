import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { purlToApiPath } from "../../src/api.js";
import { canonicalByLegacy } from "../../tools/importers/canonical.js";
import { generateStaticApi } from "../../tools/static-api/generate.js";

const baseUrl = "https://example.org/api";

test("legacy and canonical per-purl paths are both published for every migrated identity", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "ebb-legacy-paths-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  await generateStaticApi({ outDir: out, baseUrl });

  const pairs = [...canonicalByLegacy()];
  assert.ok(pairs.length >= 14, "every migrated identity is listed");
  for (const [legacy, canonical] of pairs) {
    const canonicalPath = purlToApiPath(canonical);
    const legacyPath = purlToApiPath(legacy);
    assert.ok(existsSync(join(out, canonicalPath)), canonicalPath);
    assert.ok(existsSync(join(out, legacyPath)), legacyPath);

    const canonicalDoc = JSON.parse(await readFile(join(out, canonicalPath), "utf8")) as Record<string, unknown>;
    const legacyDoc = JSON.parse(await readFile(join(out, legacyPath), "utf8")) as Record<string, unknown>;
    assert.equal(canonicalDoc.canonical, undefined, canonicalPath);
    assert.deepEqual(
      legacyDoc.canonical,
      { purl: canonical, path: canonicalPath, url: `${baseUrl}/${canonicalPath}` },
      legacyPath,
    );
    const { canonical: _pointer, ...rest } = legacyDoc;
    assert.deepEqual(rest, canonicalDoc, `${legacyPath} copies ${canonicalPath}`);
  }
});

test("legacy feeds, cards and interchange files are plain copies of the canonical ones", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "ebb-legacy-siblings-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  await generateStaticApi({ outDir: out, baseUrl });

  const legacy = "pkg:generic/nodejs";
  const canonical = canonicalByLegacy().get(legacy);
  assert.equal(canonical, "pkg:github/nodejs/node");
  let copies = 0;
  for (const [prefix, extension] of [
    ["calendar/", ".ics"],
    ["cards/", ".svg"],
    ["cle/", ".json"],
    ["openeox/", ".json"],
    ["renovate/", ".json"],
  ] as const) {
    const from = join(out, prefix, purlToApiPath(canonical).replace(/\.json$/u, extension));
    const to = join(out, prefix, purlToApiPath(legacy).replace(/\.json$/u, extension));
    // Only the outputs generated for the canonical identity are mirrored.
    if (!existsSync(from)) continue;
    copies += 1;
    assert.deepEqual(await readFile(to), await readFile(from), to);
  }
  assert.ok(copies >= 3, "calendar, card and renovate copies exist");
});
