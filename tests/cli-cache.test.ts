import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { looksLikeEbbCache, runCache } from "../src/cli/cache.js";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "ebb-cache-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: { stdout: { write: (s: string) => out.push(s) }, stderr: { write: (s: string) => err.push(s) } },
  };
}

function seed(dir: string, opts: { active?: string; previous?: string; extras?: boolean } = {}) {
  const data = join(dir, "data");
  mkdirSync(join(data, "2026.01.01"), { recursive: true });
  writeFileSync(
    join(data, "2026.01.01", "bundle.json"),
    JSON.stringify({ manifest: { createdAt: "2026-01-01T00:00:00Z" } }),
  );
  if (opts.active) writeFileSync(join(data, "active.json"), opts.active);
  if (opts.previous) writeFileSync(join(data, "previous.json"), opts.previous);
  if (opts.extras) {
    writeFileSync(join(data, "releases-etag.txt"), "etag");
    writeFileSync(join(data, "release-log.jsonl"), "{}\n");
  }
}

describe("cache cli coverage", () => {
  it("looksLikeEbbCache guards unsafe directories", () => {
    assert.equal(looksLikeEbbCache("/anything", false), true);
    assert.equal(looksLikeEbbCache("/", true), false);
    assert.equal(looksLikeEbbCache(homedir(), true), false);
    assert.equal(looksLikeEbbCache(tmpdir(), true), false);
    assert.equal(looksLikeEbbCache(join(base, "x"), true), true);

    const plain = mkdtempSync(join(tmpdir(), "zq-"));
    try {
      const dir = join(plain, "cache");
      mkdirSync(dir);
      assert.equal(looksLikeEbbCache(dir, true), false);
      mkdirSync(join(dir, "data"));
      assert.equal(looksLikeEbbCache(dir, true), false);
      writeFileSync(join(dir, "data", "2026.01.01-x"), "");
      assert.equal(looksLikeEbbCache(dir, true), true);
      rmSync(join(dir, "data", "2026.01.01-x"));
      writeFileSync(join(dir, "data", "active.json"), "{}");
      assert.equal(looksLikeEbbCache(dir, true), true);
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });

  it("prints the path", () => {
    const t = io();
    assert.equal(runCache({ subcommand: "path", cacheDirectory: base }, t.io), 0);
    assert.equal(t.out.join(""), `${base}\n`);
  });

  it("reports an empty cache as text and json", () => {
    const text = io();
    assert.equal(runCache({ cacheDirectory: base }, text.io), 0);
    assert.match(text.out.join(""), /Cache is empty\./);
    const json = io();
    assert.equal(runCache({ subcommand: "info", format: "json", cacheDirectory: base }, json.io), 0);
    assert.equal(JSON.parse(json.out.join("")).empty, true);
  });

  it("reports cache info with and without an active version", () => {
    seed(base, { active: JSON.stringify({ version: "2026.01.01" }) });
    const text = io();
    assert.equal(runCache({ subcommand: "info", cacheDirectory: base }, text.io), 0);
    const out = text.out.join("");
    assert.match(out, /Active version:  2026.01.01/);
    assert.match(out, /Date created:    2026-01-01T00:00:00Z/);
    assert.match(out, /Date fetched:/);
    assert.match(out, / B\)/);
    const json = io();
    runCache({ subcommand: "info", format: "json", cacheDirectory: base }, json.io);
    const parsed = JSON.parse(json.out.join(""));
    assert.equal(parsed.version, "2026.01.01");
    assert.equal(parsed.empty, false);

    writeFileSync(join(base, "data", "active.json"), "not json");
    const noActive = io();
    runCache({ cacheDirectory: base }, noActive.io);
    assert.match(noActive.out.join(""), /Active version:  none/);

    writeFileSync(join(base, "data", "active.json"), JSON.stringify({ version: "9999.99.99" }));
    writeFileSync(join(base, "data", "big.bin"), Buffer.alloc(2048));
    writeFileSync(join(base, "data", "huge.bin"), Buffer.alloc(2 * 1024 * 1024));
    const missingBundle = io();
    runCache({ cacheDirectory: base }, missingBundle.io);
    const mo = missingBundle.out.join("");
    assert.doesNotMatch(mo, /Date created/);
    assert.match(mo, /2\.0 KB/);
    assert.match(mo, /2\.0 MB/);

    mkdirSync(join(base, "data", "9999.99.99"));
    writeFileSync(join(base, "data", "9999.99.99", "bundle.json"), "{bad");
    const badBundle = io();
    runCache({ cacheDirectory: base }, badBundle.io);
    assert.doesNotMatch(badBundle.out.join(""), /Date created/);
    assert.match(badBundle.out.join(""), /Date fetched/);
    writeFileSync(join(base, "data", "9999.99.99", "bundle.json"), "{}");
    const noManifest = io();
    runCache({ cacheDirectory: base }, noManifest.io);
    assert.doesNotMatch(noManifest.out.join(""), /Date created/);
  });

  it("clears the cache and describes what was removed", () => {
    const empty = io();
    assert.equal(runCache({ subcommand: "clear", cacheDirectory: base }, empty.io), 0);
    assert.match(empty.out.join(""), /nothing to clear/);

    seed(base, { active: "{}", previous: JSON.stringify({ version: "2025.12.01" }), extras: true });
    const t = io();
    assert.equal(runCache({ subcommand: "clear", cacheDirectory: base }, t.io), 0);
    const out = t.out.join("");
    assert.match(out, /cached data for 2026.01.01/);
    assert.match(out, /rollback copy \(2025.12.01\)/);
    assert.match(out, /active version marker/);
    assert.match(out, /cached etag/);
    assert.match(out, /release log/);

    seed(base, { previous: "bad" });
    const bad = io();
    runCache({ subcommand: "clear", cacheDirectory: base }, bad.io);
    assert.match(bad.out.join(""), /rollback copy\./);

    seed(base, { previous: "{}" });
    const unknown = io();
    runCache({ subcommand: "clear", cacheDirectory: base }, unknown.io);
    assert.match(unknown.out.join(""), /rollback copy \(unknown\)/);

    mkdirSync(join(base, "data"));
    writeFileSync(join(base, "data", "stray.txt"), "x");
    const stray = io();
    runCache({ subcommand: "clear", cacheDirectory: base }, stray.io);
    assert.match(stray.out.join(""), /all cached data/);
  });

  it("refuses to clear a directory that does not look like an Ebb cache", () => {
    const plain = mkdtempSync(join(tmpdir(), "zq-"));
    try {
      const t = io();
      assert.equal(runCache({ subcommand: "clear", cacheDirectory: plain }, t.io), 2);
      assert.match(t.err.join(""), /Refusing to clear cache/);
      const j = io();
      assert.equal(runCache({ subcommand: "clear", cacheDirectory: plain, format: "json" }, j.io), 2);
      assert.match(j.err.join(""), /Refusing/);
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });

  it("rejects unknown subcommands", () => {
    const t = io();
    assert.equal(runCache({ subcommand: "bogus", cacheDirectory: base }, t.io), 2);
    assert.match(t.err.join(""), /Unknown cache subcommand/);
  });

  it("uses the default cache directory when none is given", () => {
    const t = io();
    assert.equal(runCache({ subcommand: "path" }, t.io), 0);
    assert.ok(t.out.join("").trim().length > 0);
  });
});
