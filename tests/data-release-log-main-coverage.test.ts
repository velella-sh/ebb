import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, mock, test } from "node:test";
import { promisify } from "node:util";
import { appendReleaseLog } from "../src/data-release-log.js";
import { main } from "../tools/data-release-log.js";

const exec = promisify(execFile);
const digest = (char: string) => `sha256:${char.repeat(64)}`;
const entry = (version: string, char: string) => ({
  version,
  contentDigest: digest(char),
  bundleSha256: digest("f"),
  createdAt: `${version.replaceAll(".", "-")}T00:00:00Z`,
});

afterEach(() => mock.restoreAll());

function captureStdout(): string[] {
  const out: string[] = [];
  mock.method(process.stdout, "write", (chunk: string | Uint8Array) => {
    out.push(String(chunk));
    return true;
  });
  return out;
}

test("data-release-log commands check, count and append entries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-release-log-"));
  try {
    const log = join(dir, "log.jsonl");
    const older = appendReleaseLog("", entry("2026.12.06", "a"));
    const newer = appendReleaseLog(older, entry("2026.12.07", "b"));
    await writeFile(log, newer);
    const previous = join(dir, "previous.jsonl");
    await writeFile(previous, older);
    const empty = join(dir, "empty.jsonl");
    await writeFile(empty, "");

    const out = captureStdout();
    await main(["check", log]);
    assert.match(out.at(-1)!, /release log ok: 2 entries, head /);
    await main(["check", log, "--previous", previous]);
    await main(["check", empty]);
    assert.equal(out.at(-1), "release log ok: 0 entries\n");
    await assert.rejects(main(["check", previous, "--previous", log]), /does not extend/);

    await main(["next-sequence", log]);
    assert.equal(out.at(-1), "3\n");

    await main(["next-revision", log, "2026.12.07"]);
    assert.equal(out.at(-1), "1\n");
    await main(["next-revision", log, "2027.01.01"]);
    assert.equal(out.at(-1), "0\n");
    await assert.rejects(main(["next-revision", log, "today"]), /YYYY\.MM\.DD/);
    await assert.rejects(main(["next-revision", log]), /YYYY\.MM\.DD/);

    const suffixed = appendReleaseLog(appendReleaseLog("", entry("2026.12.08", "a")), entry("2026.12.08.3", "b"));
    await writeFile(join(dir, "suffixed.jsonl"), suffixed);
    await main(["next-revision", join(dir, "suffixed.jsonl"), "2026.12.08"]);
    assert.equal(out.at(-1), "4\n");
    for (const bad of ["2026.12.09.0", "2026.12.09.x", "2026.12.09.1.2"]) {
      await writeFile(join(dir, "bad.jsonl"), appendReleaseLog("", entry(bad, "a")));
      await assert.rejects(
        main(["next-revision", join(dir, "bad.jsonl"), "2026.12.09"]),
        /Invalid release-log version/,
      );
    }

    const bundle = join(dir, "bundle.json");
    await writeFile(
      bundle,
      JSON.stringify({
        manifest: { version: "2026.12.08", createdAt: "2026-12-08T00:00:00Z", contentDigest: digest("c") },
      }),
    );
    const appended = join(dir, "appended.jsonl");
    await main(["append", log, "--bundle", bundle, "--out", appended]);
    assert.equal(out.at(-1), "release log: added 2026.12.08\n");
    assert.equal((await readFile(appended, "utf8")).trim().split("\n").length, 3);
    await main(["append", join(dir, "missing.jsonl"), "--bundle", bundle, "--out", join(dir, "first.jsonl")]);
    assert.equal((await readFile(join(dir, "first.jsonl"), "utf8")).trim().split("\n").length, 1);

    await assert.rejects(main(["append", log, "--bundle", bundle]), /needs --bundle and --out/);
    for (const manifest of [undefined, null, { version: 1 }, { version: "v", createdAt: "c" }]) {
      await writeFile(bundle, JSON.stringify({ manifest }));
      await assert.rejects(main(["append", log, "--bundle", bundle, "--out", appended]), /no manifest/);
    }
    await writeFile(bundle, "null");
    await assert.rejects(main(["append", log, "--bundle", bundle, "--out", appended]), /no manifest/);
    await assert.rejects(main(["append", dir, "--bundle", bundle, "--out", appended]));

    await assert.rejects(main([]), /Usage/);
    await assert.rejects(main(["bogus", log]), /Usage/);
    await assert.rejects(main(["check"]), /Usage/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("data-release-log CLI exits 1 with a message when a command fails", async () => {
  await assert.rejects(
    exec(process.execPath, ["dist/tools/data-release-log.js", "bogus"]),
    (error: { code: number; stderr: string }) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /Usage/);
      return true;
    },
  );
});
