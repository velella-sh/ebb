import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { writeDeclarationDirectory } from "../tools/site-data/declarations.js";
import { writeDeclaredBadges } from "../tools/static-api/declared-badge.js";

const tools = process.env.EBB_SITE_TOOLS;
const builtSite = process.env.EBB_SITE_BUILT_HTML;
const dataVersion = "2099.01.01";
const project = {
  component: "pkg:npm/%40scope/example",
  source: "https://github.com/example/npm/blob/0123456789abcdef0123456789abcdef01234567/lifecycle.json",
  badge: "/api/v1/badges/declared/npm/@scope/example.svg",
  dataVersion,
  validation: "valid",
} as const;
const python = {
  component: "pkg:pypi/example-package",
  source: "https://github.com/example/python/blob/89abcdef0123456789abcdef0123456789abcdef/pyproject.toml",
  badge: "/api/v1/badges/declared/pypi/example-package.svg",
  dataVersion,
  validation: "valid",
} as const;

test("the directory links verified projects to pinned sources, generated badges and a data version", {
  skip: !tools,
}, async (t) => {
  assert.ok(tools);
  const temp = await mkdtemp(join(tmpdir(), "ebb-declared-directory-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const source = join(temp, "docs");
  const out = join(temp, "site");
  await cp("tests/fixtures/declared-directory", source, { recursive: true });
  await mkdir(join(source, "_data"));
  const invalid = { ...project, component: "pkg:npm/invalid", validation: "invalid" };
  const missingSource = { component: "pkg:npm/missing-source", dataVersion, validation: "valid", badge: project.badge };
  const missingBadge = { component: "pkg:npm/missing-badge", dataVersion, validation: "valid", source: project.source };
  await writeFile(
    join(source, "_data", "declarations.json"),
    JSON.stringify([python, invalid, missingSource, missingBadge, project]),
  );
  execFileSync(
    join(tools, ".bin", "mizzen"),
    ["build", source, "--theme", join(tools, "@velella/lateen"), "--out", out],
    { timeout: 30_000, stdio: "inherit" },
  );
  await writeDeclaredBadges(join(out, "api", "v1"), [project, python]);

  const page = await readFile(join(out, "declared", "index.html"), "utf8");
  const rows = [...page.matchAll(/<tbody>([\s\S]*?)<\/tbody>/gu)].flatMap(([, body]) =>
    [...(body ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gu)].map(([, row]) => row),
  );
  assert.equal(rows.length, 2);
  for (const [index, entry] of [project, python].entries()) {
    const row = rows[index];
    assert.ok(row, `row ${index + 1} exists`);
    assert.ok(row.includes(entry.component), `row ${index + 1} shows ${entry.component}`);
    assert.ok(row.includes(`href="${entry.source}"`));
    assert.ok(row.includes(`href="/ebb${entry.badge}"`));
    assert.ok(row.includes(entry.dataVersion));
    assert.match(await readFile(join(out, entry.badge.slice(1)), "utf8"), /lifecycle: declared/u);
  }
  for (const { component } of [invalid, missingSource, missingBadge]) {
    assert.ok(!page.includes(component), `${component} is excluded`);
  }
});

test("the built declaration directory exposes every verified project, badge and signed data version", {
  skip: !builtSite,
}, async () => {
  assert.ok(builtSite);
  const [page, rows] = await Promise.all([
    readFile(join(builtSite, "declared", "index.html"), "utf8"),
    readFile("docs/_data/site-records/declarations.json", "utf8").then(
      (data) => JSON.parse(data) as Array<Pick<typeof project, "component" | "source" | "badge" | "dataVersion">>,
    ),
  ]);
  for (const { component, source, badge, dataVersion } of rows) {
    assert.ok(page.includes(component));
    assert.ok(page.includes(`href="${source}"`));
    assert.ok(page.includes(`href="/ebb${badge}"`));
    assert.ok(page.includes(dataVersion));
    assert.ok(page.includes(`href="/ebb/data-releases/${dataVersion}/"`));
    assert.match(await readFile(join(builtSite, badge.slice(1)), "utf8"), /lifecycle:/u);
  }
});

test("the production declaration projection excludes invalid entries and uses the signed version", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "ebb-declaration-projection-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const { component, source, validation } = project;
  const entry = {
    component,
    source,
    validation,
    form: "lifecycle.json",
    checkedAt: "2099-01-01",
    nextEnd: null,
  } as const;
  await writeDeclarationDirectory(
    out,
    [entry, { ...entry, component: "pkg:npm/invalid", validation: "invalid" }],
    dataVersion,
  );
  assert.deepEqual(JSON.parse(await readFile(join(out, "declarations.json"), "utf8")), [
    { component, source, dataVersion, badge: project.badge },
  ]);
});
