import assert from "node:assert/strict";
import { execFileSync, execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, afterEach, mock, describe } from "node:test";
import {
  appendReleaseLog,
  extendsReleaseLog,
  RELEASE_LOG_GENESIS,
  ReleaseLogError,
  verifyReleaseLog,
} from "../src/data-release-log.js";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { main } from "../tools/release/data-release-log.js";

const digest = (char: string) => `sha256:${char.repeat(64)}`;
const release = (version: string, char: string) => ({
  version,
  contentDigest: digest(char),
  bundleSha256: digest(char === "a" ? "b" : "a"),
  createdAt: `${version.replaceAll(".", "-")}T00:00:00Z`,
});

function build(): string {
  let log = "";
  log = appendReleaseLog(log, release("2026.10.16", "a"));
  log = appendReleaseLog(log, release("2026.10.17", "c"));
  return appendReleaseLog(log, release("2026.10.18", "d"));
}

test("an empty log verifies, and the first entry starts at the genesis hash", () => {
  assert.deepEqual(verifyReleaseLog(""), []);
  assert.equal(verifyReleaseLog(appendReleaseLog("", release("2026.10.16", "a")))[0]!.previous, RELEASE_LOG_GENESIS);
});

test("a log built by appending verifies and links every entry to the one before", () => {
  const entries = verifyReleaseLog(build());
  assert.equal(entries.length, 3);
  assert.equal(entries[1]!.previous, entries[0]!.hash);
  assert.equal(entries[2]!.previous, entries[1]!.hash);
});

test("changing a past release is detected", () => {
  const lines = build().split("\n");
  lines[0] = lines[0]!.replace(digest("a"), digest("e"));
  assert.throws(() => verifyReleaseLog(lines.join("\n")), /Entry 1 \(2026\.10\.16\) was changed/);
});

test("rewriting a past entry and its hash still breaks the next link", () => {
  const original = build().split("\n");
  const forged = appendReleaseLog("", release("2026.10.16", "e")).split("\n")[0]!;
  assert.throws(() => verifyReleaseLog([forged, ...original.slice(1)].join("\n")), /Entry 2 does not follow entry 1/);
});

test("removing or reordering an entry is detected", () => {
  const lines = build().split("\n");
  assert.throws(() => verifyReleaseLog([lines[0], lines[2], ""].join("\n")), ReleaseLogError);
  assert.throws(() => verifyReleaseLog([lines[1], lines[0], lines[2], ""].join("\n")), ReleaseLogError);
});

test("a log that does not end with a newline, or is not canonical, is refused", () => {
  assert.throws(() => verifyReleaseLog(build().trimEnd()), /newline/);
  const first = build().split("\n")[0]!;
  assert.throws(
    () => verifyReleaseLog(`${JSON.stringify(JSON.parse(first), null, 1).replaceAll("\n", " ")}\n`),
    ReleaseLogError,
  );
});

test("a damaged log is never extended, and a version cannot repeat", () => {
  assert.throws(
    () => appendReleaseLog(build().replace(digest("c"), digest("e")), release("2026.10.19", "f")),
    ReleaseLogError,
  );
  assert.throws(() => appendReleaseLog(build(), release("2026.10.18", "f")), /already in the log/);
});

test("extendsReleaseLog accepts growth and rejects a rewritten past", () => {
  const full = build();
  const older = full.split("\n").slice(0, 2).join("\n") + "\n";
  assert.equal(extendsReleaseLog(older, full), true);
  assert.equal(extendsReleaseLog(full, older), false);
  const rewritten = appendReleaseLog(appendReleaseLog("", release("2026.10.16", "e")), release("2026.10.17", "c"));
  assert.equal(extendsReleaseLog(older, rewritten), false);
});

test("the publication sequence advances across UTC days independently of the daily revision", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "ebb-release-sequence-"));
  context.after(() => rmSync(directory, { force: true, recursive: true }));
  const file = join(directory, "log.jsonl");
  const releaseLog = (command: string, ...args: string[]) =>
    execFileSync(process.execPath, ["dist/tools/release/data-release-log.js", command, file, ...args], {
      encoding: "utf8",
    }).trim();

  writeFileSync(file, "");
  assert.equal(releaseLog("next-sequence"), "1");

  let log = appendReleaseLog("", release("2026.10.16", "a"));
  log = appendReleaseLog(log, { ...release("2026.10.16.1", "c"), createdAt: "2026-10-16T01:00:00Z" });
  writeFileSync(file, log);
  assert.equal(releaseLog("next-revision", "2026.10.17"), "0");
  assert.equal(releaseLog("next-sequence"), "3");

  writeFileSync(file, appendReleaseLog(log, release("2026.10.17", "d")));
  assert.equal(releaseLog("next-revision", "2026.10.17"), "1");
  assert.equal(releaseLog("next-sequence"), "4");
});

describe("data release log main scenarios", () => {
  const exec = promisify(execFile);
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
          manifest: {
            schemaVersion: "ebb.data-bundle.v2",
            sequence: 3,
            version: "2026.12.08",
            createdAt: "2026-12-08T00:00:00Z",
            contentDigest: digest("c"),
          },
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
      await writeFile(
        bundle,
        JSON.stringify({
          manifest: {
            schemaVersion: "ebb.data-bundle.v1",
            version: "2026.12.08",
            createdAt: "2026-12-08T00:00:00Z",
            contentDigest: digest("c"),
          },
        }),
      );
      await assert.rejects(main(["append", log, "--bundle", bundle, "--out", appended]), /v2 bundle/);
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
      exec(process.execPath, ["dist/tools/release/data-release-log.js", "bogus"]),
      (error: { code: number; stderr: string }) => {
        assert.equal(error.code, 1);
        assert.match(error.stderr, /Usage/);
        return true;
      },
    );
  });
});
