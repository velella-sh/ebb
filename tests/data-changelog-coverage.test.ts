import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { generateAtomFeed, main, prependChangelogEntry, regenerateChangelogs } from "../tools/data-changelog.js";

test("generateAtomFeed renders entries, escaping and tag prefixes", () => {
  const xml = generateAtomFeed(
    [
      { version: "2026.01.02", date: "2026-01-02", summary: "a & b", content: "<p>x</p>" },
      { version: "0.4.0", date: "2025-01-01", summary: "s", content: "c", author: "Me <m>" },
    ],
    { title: "T" },
  );
  assert.match(xml, /<title>T<\/title>/);
  assert.match(xml, /releases\/tag\/data-v2026\.01\.02/);
  assert.match(xml, /releases\/tag\/v0\.4\.0/);
  assert.match(xml, /a &amp; b/);
  assert.match(xml, /Me &lt;m&gt;/);
  assert.match(xml, /<updated>2026-01-02T00:00:00Z<\/updated>/);
  assert.match(generateAtomFeed([]), /<feed /);
});

test("prependChangelogEntry handles headed and headerless content", () => {
  assert.equal(prependChangelogEntry("# H\n\nold\n", "NEW"), "# H\n\nNEW\n\nold\n");
  assert.equal(prependChangelogEntry("old", "NEW"), "# Ebb Lifecycle Data Changelog\n\nNEW\n\nold\n");
});

test("regenerateChangelogs links rule ids and ignores missing files; main writes outputs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-changelog-"));
  const cwd = process.cwd();
  const origWrite = process.stdout.write;
  const out: string[] = [];
  process.stdout.write = ((s: string) => {
    out.push(String(s));
    return true;
  }) as never;
  try {
    process.chdir(dir);
    await regenerateChangelogs();
    assert.equal(out.length, 0);

    await writeFile(join(dir, "DATA-CHANGELOG.md"), "# C\n\nnpm.package.request.deprecated\n");
    await mkdir(join(dir, "docs"));
    await regenerateChangelogs({ baseUrl: "https://e.test/api" });
    assert.ok(out.some((l) => l.includes("Linked rule IDs in DATA-CHANGELOG.md")));
    await readFile(join(dir, "DATA-CHANGELOG.md"), "utf8");

    await main(["--regenerate"]);

    const outMd = join(dir, "out", "CL.md");
    const outDoc = join(dir, "out", "doc.md");
    const outFeed = join(dir, "out", "feed.atom");
    await main([
      "--from",
      "bundled",
      "--to",
      "bundled",
      "--version",
      "9.9.9",
      "--date",
      "2026-02-03",
      "--pr",
      "#12",
      "--contributor",
      "tester",
      "--out-md",
      outMd,
      "--out-doc",
      outDoc,
      "--out-feed",
      outFeed,
    ]);
    assert.match(await readFile(outMd, "utf8"), /9\.9\.9/);
    assert.match(await readFile(outDoc, "utf8"), /9\.9\.9/);
    assert.match(await readFile(outFeed, "utf8"), /tester/);
    // second run reads the existing files
    await main(["--from", "bundled", "--to", "bundled", "--out-md", outMd, "--out-feed", outFeed]);
    assert.ok(out.some((l) => l.includes("Wrote Atom feed")));
  } finally {
    process.stdout.write = origWrite;
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
});
