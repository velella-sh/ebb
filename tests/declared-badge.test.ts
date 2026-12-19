import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { type DeclaredBadgeEntry, declaredBadgeEndpoint, renderDeclaredBadge } from "../tools/docs/declared-badge.js";
import { writeDeclaredBadges } from "../tools/static-api/declared-badge.js";

const declared = {
  component: "pkg:npm/%40scope/example",
  validation: "valid",
  nextEnd: "2027-04-30",
} as const satisfies DeclaredBadgeEntry;
const invalid = {
  component: "pkg:pypi/example-package",
  validation: "invalid",
} as const satisfies DeclaredBadgeEntry;
const samples = {
  declared,
  invalid,
  unknown: undefined,
  long: { ...declared, component: `pkg:npm/%40scope/${"extra-long-".repeat(12)}example` },
};

const fixtures = new URL("../../tests/fixtures/declared-badge/", import.meta.url);

for (const [name, entry] of Object.entries(samples)) {
  test(`declaration badge SVG snapshot: ${name}`, async () => {
    const svg = renderDeclaredBadge(entry);
    assert.equal(svg, await readFile(new URL(`${name}.svg`, fixtures), "utf8"));
    assert.match(svg, /role="img" aria-label="([^"]*)"\s*>\s*<title>\1<\/title>/u);
  });
}

test("the full name is available to assistive technology without widening the badge", () => {
  const ordinary = renderDeclaredBadge(declared);
  const long = renderDeclaredBadge(samples.long);
  assert.match(long, /<title>@scope\/(?:extra-long-){12}example · lifecycle: next end 2027-04-30<\/title>/u);
  const geometry = (svg: string) => svg.match(/\b(?:width|textLength)="\d+"/gu);
  assert.ok(geometry(ordinary)?.length);
  assert.deepEqual(geometry(long), geometry(ordinary));
  assert.match(
    renderDeclaredBadge({ ...declared, component: "pkg:npm/example%26%3C%22" }),
    /<title>example&amp;&lt;&quot; · lifecycle/u,
  );
});

test("Shields JSON reports each state without disclosing validation details", () => {
  const output = (message: string, color: string) => ({ schemaVersion: 1, label: "lifecycle", message, color });
  assert.deepEqual(declaredBadgeEndpoint(declared), output("next end 2027-04-30", "3F6E66"));
  assert.deepEqual(declaredBadgeEndpoint({ ...declared, nextEnd: null }), output("declared", "3F6E66"));
  assert.deepEqual(declaredBadgeEndpoint(invalid), output("declaration invalid", "85481D"));
  assert.deepEqual(declaredBadgeEndpoint(), output("unknown", "49594F"));
  assert.throws(() => declaredBadgeEndpoint({ ...declared, nextEnd: "2027-02-31" }), /Invalid badge end date/u);
});

test("the static build writes SVG and JSON for each fixture entry and the unknown fallback", async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), "ebb-declared-badges-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  await writeDeclaredBadges(outDir, [declared, invalid]);

  const paths = [
    ["npm/@scope/example", declared],
    ["pypi/example-package", invalid],
    ["unknown", undefined],
  ] as const;
  for (const [path, entry] of paths) {
    const prefix = join(outDir, "badges", "declared", path);
    assert.equal(await readFile(`${prefix}.svg`, "utf8"), renderDeclaredBadge(entry));
    assert.deepEqual(JSON.parse(await readFile(`${prefix}.json`, "utf8")), declaredBadgeEndpoint(entry));
  }
  await assert.rejects(access(join(outDir, "badges", "declared", "npm", "missing.svg")), { code: "ENOENT" });
});

test("the static build rejects malformed index entries before writing any badge", async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), "ebb-declared-badges-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));

  await assert.rejects(writeDeclaredBadges(outDir, [declared, declared]), /Duplicate declaration badge path/u);
  for (const component of ["pkg:generic/example", "pkg:npm/example@1.2.3", "pkg:npm/..%2Fexample", "pkg:npm/.."]) {
    await assert.rejects(writeDeclaredBadges(outDir, [{ ...declared, component }]));
  }
  await assert.rejects(
    writeDeclaredBadges(outDir, [{ ...declared, nextEnd: "2027-02-31" }]),
    /Invalid badge end date/u,
  );
  await assert.rejects(access(join(outDir, "badges")), { code: "ENOENT" });
});
