import assert from "node:assert/strict";
import { test } from "node:test";
import { check, replacementFor, replacementsFor, rulesFor } from "../../src/index.js";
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
    assert.deepEqual(check(purl, "14.0.0").matches, []);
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
  assert.deepEqual(check(purl, "20.0.0").matches, []);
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

test("Python removed-module targets and an explicit PEP 594 absence survive the bundled registry", () => {
  const python = "pkg:generic/python";
  const candidates = (version: string, module: string) =>
    check(python, version).matches.find(({ ruleId }) => ruleId === `python.module.${module}.removed`);
  assert.equal(candidates("3.11.14", "smtpd"), undefined);
  assert.deepEqual(candidates("3.12.8", "smtpd")?.replacements, [
    { purl: "pkg:pypi/aiosmtpd", name: "aiosmtpd", kind: "alternative" },
  ]);
  assert.equal(candidates("3.12.8", "nntplib"), undefined);
  assert.deepEqual(candidates("3.13.5", "nntplib")?.replacements, [
    { purl: "pkg:pypi/pynntp", name: "pynntp", kind: "alternative" },
    { purl: "pkg:pypi/standard-nntplib", name: "standard-nntplib", kind: "alternative" },
  ]);
  assert.deepEqual(check("pkg:pypi/pynntp", "3.3.0").matches, []);
  assert.equal(candidates("3.12.8", "msilib"), undefined);
  assert.ok(candidates("3.13.5", "msilib"));
  const msilib = rulesFor(python, { event: "removed" }).find(({ id }) => id === "python.module.msilib.removed");
  assert.deepEqual(msilib?.noSuccessor, { reason: "vendor-names-none", source: "https://peps.python.org/pep-0594/" });
  assert.ok(msilib?.sources.some(({ archiveUrl }) => archiveUrl?.endsWith("/peps/pep-0594.rst")));
});

test("package migration details preserve version and runtime boundaries", () => {
  const [protobuf] = replacementsFor("pkg:golang/github.com/golang/protobuf", "1.5.4");
  assert.equal(protobuf?.purl, "pkg:golang/google.golang.org/protobuf");
  assert.deepEqual(check("pkg:golang/google.golang.org/protobuf", "1.36.12").matches, []);

  const [bundled] = replacementsFor("pkg:npm/%40types/dompurify", "3.2.0");
  assert.equal(bundled?.purl, "pkg:npm/dompurify");
  assert.ok(versContains(bundled?.vers ?? "", "3.2.0"));
  assert.ok(!versContains(bundled?.vers ?? "", "3.1.7"));
  assert.deepEqual(replacementsFor("pkg:npm/%40types/dompurify", "3.0.5"), []);

  const [esm, commonjs] = replacementsFor("pkg:npm/uuid", "10.0.0");
  assert.ok(versContains(esm?.vers ?? "", "14.0.3"));
  assert.ok(!versContains(esm?.vers ?? "", "11.1.0"));
  assert.ok(versContains(commonjs?.vers ?? "", "11.1.0"));
  assert.ok(!versContains(commonjs?.vers ?? "", "12.0.0-rc.1"));

  const [eslint] = replacementsFor("pkg:npm/eslint", "9.39.5");
  assert.ok(versContains(eslint?.vers ?? "", "10.16.0"));
  assert.ok(!versContains(eslint?.vers ?? "", "11.0.0-rc.1"));
  assert.match(eslint?.note ?? "", /22\.13\+/u);
});

test("npm's archived support withdrawals do not invent migration targets", () => {
  for (const [name, version, source] of [
    ["are-we-there-yet", "4.0.2", "https://www.npmjs.com/package/are-we-there-yet"],
    ["har-validator", "5.1.5", "https://registry.npmjs.org/har-validator"],
  ] as const) {
    const details = replacementFor(`pkg:npm/${name}`, version, { details: true });
    assert.deepEqual(details.noSuccessor, {
      reason: "vendor-names-none",
      source,
    });
    assert.deepEqual(details.replacements, []);
  }
});

test("publisher notices expose an exact rollback and named framework alternatives", () => {
  const jest = "pkg:npm/%40types/jest";
  const [rollback] = replacementsFor(jest, "26.0.5");
  assert.deepEqual(rollback, { purl: jest, name: "@types/jest 26.0.6", kind: "upgrade", vers: "vers:npm/26.0.6" });
  assert.deepEqual(check(jest, "26.0.6").matches, []);
  assert.deepEqual(
    replacementsFor("pkg:npm/protractor", "7.0.0").map(({ purl }) => purl),
    ["pkg:npm/cypress", "pkg:npm/nightwatch", "pkg:npm/webdriverio", "pkg:npm/%40playwright/test"],
  );
});

test("authoritative library migrations and withdrawals remain distinct", () => {
  const library = (version: string) =>
    check("pkg:generic/python", version).matches.find(({ ruleId }) => ruleId === "python.module.lib2to3.removed");
  assert.equal(library("3.12.8"), undefined);
  assert.deepEqual(
    library("3.13.5")?.replacements?.map(({ purl }) => purl),
    ["pkg:pypi/libcst", "pkg:pypi/parso"],
  );
  assert.equal(replacementsFor("pkg:composer/doctrine/cache", "2.2.0")[0]?.purl, "pkg:composer/symfony/cache");

  for (const [purl, version, source] of [
    ["pkg:composer/fzaninotto/faker", "1.9.2", "https://packagist.org/packages/fzaninotto/faker.json"],
    [
      "pkg:golang/github.com/discord/lilliput",
      "1.5.1",
      "https://proxy.golang.org/github.com/discord/lilliput/@v/v1.5.1.mod",
    ],
  ] as const) {
    const details = replacementFor(purl, version, { details: true });
    assert.deepEqual(details.noSuccessor, { reason: "vendor-names-none", source });
    assert.deepEqual(details.replacements, []);
  }
});
