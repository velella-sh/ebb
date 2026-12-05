import assert from "node:assert/strict";
import { test } from "node:test";
import { check, replacementFor, replacementsFor } from "../../src/index.js";
import { versContains } from "../../src/vers.js";

test("Debian 12 image and host rules offer the archived 13.x upgrade path", () => {
  for (const [purl, label] of [
    ["pkg:docker/library/debian", "container.debian.eol-12"],
    ["pkg:generic/debian", "container.host-debian.eol-12"],
  ] as const) {
    const matches = check(purl, "12.15").matches;
    assert.ok(matches.some(({ ruleId }) => ruleId === label));
    assert.equal(replacementFor(purl, "12.15"), "Debian 13 (trixie)");
    const [target] = replacementsFor(purl, "12.15");
    assert.equal(target?.purl, purl);
    assert.equal(target?.kind, "upgrade");
    assert.ok(versContains(target?.vers ?? "", "13.8"));
    assert.ok(!versContains(target?.vers ?? "", "14.0.0"));
    assert.ok(!versContains(target?.vers ?? "", "14.0.0-rc.1"));
    assert.deepEqual(check(purl, "13.8").matches, []);
  }
});

test("Rust crate replacements preserve guidance and distinguish the older-compiler alternate", () => {
  assert.equal(replacementFor("pkg:cargo/tempdir", "0.3.7"), "pkg:cargo/tempfile");
  assert.deepEqual(replacementsFor("pkg:cargo/tempdir", "0.3.7"), [
    { purl: "pkg:cargo/tempfile", name: "tempfile", kind: "successor" },
  ]);
  assert.deepEqual(check("pkg:cargo/tempfile", "3.20.0").matches, []);
  const details = replacementFor("pkg:cargo/atty", "0.2.14", { details: true });
  assert.match(details.replacement ?? "", /IsTerminal/);
  assert.deepEqual(details.replacements, [
    {
      purl: "pkg:cargo/is-terminal",
      name: "is-terminal",
      kind: "alternative",
      note: "For Rust older than 1.70. Prefer std::io::IsTerminal on newer compilers.",
    },
  ]);
  assert.deepEqual(check("pkg:cargo/is-terminal", "0.4.17").matches, []);
});

test("PostgreSQL 15 offers the oldest later supported major in its archived version table", () => {
  const purl = "pkg:generic/postgresql";
  const [target] = replacementsFor(purl, "15.20");
  assert.equal(replacementFor(purl, "15.20"), "PostgreSQL 16");
  assert.equal(target?.purl, purl);
  assert.equal(target?.kind, "upgrade");
  assert.ok(versContains(target?.vers ?? "", "16.16"));
  assert.ok(!versContains(target?.vers ?? "", "17.0.0"));
  assert.ok(!versContains(target?.vers ?? "", "17.0.0-rc.1"));
  assert.deepEqual(check(purl, "16.16").matches, []);
});

test("failure exposes active RustSec-listed alternatives and retains its advisory guidance", () => {
  const details = replacementFor("pkg:cargo/failure", "0.1.8", { details: true });
  assert.equal(details.replacement, "anyhow, eyre, fehler, or snafu");
  assert.deepEqual(
    details.replacements.map(({ purl, kind }) => [purl, kind]),
    ["anyhow", "eyre", "snafu"].map((name) => [`pkg:cargo/${name}`, "alternative"]),
  );
  assert.deepEqual(check("pkg:cargo/anyhow", "1.0.105").matches, []);
});
