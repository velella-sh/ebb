import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { npmCache } from "../../tools/importers/npm-cache.js";
import { packageMetadataUrl } from "../../tools/importers/npm.js";
import { readPackument } from "../../tools/importers/npm-versions.js";

test("npm checkpoints resume at the cap and weekly refresh avoids unchanged packuments", async () => {
  const path = await mkdtemp(join(tmpdir(), "ebb-npm-cache-"));
  const names = ["alpha", "beta", "gamma", "delta", "omega"];
  const reads: string[] = [];
  let sequence = 1;
  let changed = false;
  const read = async (url: string) => {
    reads.push(url);
    const name = url.split("/").at(-1)!;
    const doc =
      url === "https://replicate.npmjs.com"
        ? { update_seq: sequence }
        : url.includes("/_changes")
          ? { results: changed ? [{ id: "alpha", seq: 3 }] : [], last_seq: sequence }
          : {
              name,
              modified: "2026-12-09T00:00:00.000Z",
              "dist-tags": { latest: "1.0.0" },
              versions: { "1.0.0": { deprecated: changed && name === "alpha" ? "Moved" : "", dist: "discard" } },
            };
    return { body: JSON.stringify(doc), status: 200, fetchedAt: "2026-12-09" };
  };
  try {
    const first = new Date("2026-12-09");
    const capped = await npmCache(path, first, 2, read);
    await readPackument(capped, "alpha");
    await assert.rejects(readPackument(capped, "beta"), /request cap/u);
    reads.length = 0;
    const resumed = await npmCache(path, first, 20, read);
    for (const name of names) await readPackument(resumed, name);
    assert.deepEqual(reads, names.slice(1).map(packageMetadataUrl));
    const files = await readdir(path);
    const cached = await Promise.all(
      files
        .filter((file) => file.length === 64)
        .map(async (file) => JSON.parse(await readFile(join(path, file), "utf8"))),
    );
    assert.ok(cached.every((row) => row.sha256.length === 64 && row.modified.endsWith("Z")));
    assert.ok(cached.every((row) => !JSON.stringify(row).includes("discard")));

    reads.length = 0;
    sequence = 2;
    const second = await npmCache(path, new Date("2026-12-16"), 20, read);
    for (const name of names) await readPackument(second, name);
    assert.ok(reads.filter((url) => new URL(url).origin === "https://registry.npmjs.org").length < names.length - 1);

    reads.length = 0;
    changed = true;
    sequence = 3;
    const third = await npmCache(path, new Date("2026-12-23"), 20, read);
    assert.equal((await readPackument(third, "alpha"))?.versions?.["1.0.0"]?.deprecated, "Moved");
    assert.ok(reads.includes(packageMetadataUrl("alpha")));
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});

test("download rate limits back off without discarding the result or bypassing the cap", async () => {
  const path = await mkdtemp(join(tmpdir(), "ebb-npm-download-retry-"));
  const waits: number[] = [];
  let reads = 0;
  const url = "https://api.npmjs.org/downloads/point/2026-12-01:2026-12-07/@scope/pkg";
  const doc = { downloads: 123_456 };
  try {
    const read = async (target: string) => {
      if (target === url && ++reads < 3) throw new Error(`HTTP 429 for ${target}.`);
      return { status: 200, fetchedAt: "2026-12-09", body: JSON.stringify(target === url ? doc : { update_seq: 10 }) };
    };
    const cache = await npmCache(path, new Date("2026-12-09"), 4, read, async (wait) => {
      waits.push(wait);
    });
    assert.deepEqual(JSON.parse(await cache.fetchText(url)), doc);
    assert.deepEqual(waits, [30_000, 60_000]);
    assert.deepEqual(JSON.parse(await cache.fetchText(url)), doc);
    assert.equal(reads, 3);
    await assert.rejects(cache.fetchText(url + "-other"), /request cap/u);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
