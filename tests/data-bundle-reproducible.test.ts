import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";

test("the bundle CLI emits identical JSON and gzip from the same inputs", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "ebb-reproducible-"));
  const cli = resolve("dist/tools/release/build-data-bundle.js");
  const files = (await readdir("registry")).filter((name) => name.endsWith(".json")).sort();
  try {
    for (const [index, locale, zone] of [
      [0, "C", "UTC"],
      [1, "tr_TR.UTF-8", "Pacific/Auckland"],
    ] as const) {
      const root = join(scratch, String(index));
      await mkdir(join(root, "registry"), { recursive: true });
      await copyFile("package.json", join(root, "package.json"));
      for (const name of index === 0 ? files : [...files].reverse()) {
        const target = join(root, "registry", name);
        await copyFile(join("registry", name), target);
        await utimes(target, index, index);
      }
      execFileSync(
        process.execPath,
        [
          cli,
          "--created-at",
          "2026-12-14T00:00:00Z",
          "--revision",
          "1",
          "--sequence",
          "12",
          "--gzip",
          "--out",
          "bundle.json",
        ],
        { cwd: root, env: { ...process.env, LC_ALL: locale, TZ: zone }, stdio: "pipe" },
      );
    }
    const read = (index: number, name: string) => readFile(join(scratch, String(index), name));
    assert.deepEqual(await read(0, "bundle.json"), await read(1, "bundle.json"));
    assert.deepEqual(await read(0, "bundle.json.gz"), await read(1, "bundle.json.gz"));
    assert.deepEqual(gunzipSync(await read(0, "bundle.json.gz")), await read(0, "bundle.json"));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
