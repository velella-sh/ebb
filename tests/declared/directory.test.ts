import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { DeclaredIndexEntry } from "../../tools/importers/declared-index.js";
import { declarationCounts, writeDeclarationDirectory } from "../../tools/site-data/declarations.js";

const entries: DeclaredIndexEntry[] = Array.from({ length: 11 }, (_, i) => ({
  component: `pkg:npm/example-${i}`,
  source: `https://raw.githubusercontent.com/${i === 0 ? "velella-sh" : "external"}/example-${i}/0123456789abcdef0123456789abcdef01234567/lifecycle.json`,
  form: "lifecycle.json",
  checkedAt: "2026-12-05",
  validation: "valid",
  nextEnd: null,
}));

test("the signed index counts external repositories separately and excludes invalid or duplicate projects", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-declaration-count-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  assert.deepEqual(declarationCounts(entries), { reviewed: 11, external: 10 });
  assert.deepEqual(
    declarationCounts([
      ...entries,
      { ...entries[2]!, component: "pkg:pypi/another-package" },
      { ...entries[3]!, source: entries[3]!.source.replace("/external/", "/pending/"), validation: "invalid" },
    ]),
    { reviewed: 11, external: 10 },
  );
  await writeDeclarationDirectory(directory, entries, "2026.12.05");
  assert.match(
    await readFile(join(directory, "declarations-count.md"), "utf8"),
    /The directory lists \*\*11\*\* reviewed projects, including \*\*10\*\* outside Velella\./u,
  );
  const rows = JSON.parse(await readFile(join(directory, "declarations.json"), "utf8"));
  assert.equal(rows.length, 11);
  for (const [index, row] of rows.entries()) {
    assert.equal(row.source, entries[index]!.source);
    assert.equal(row.badge, `/api/v1/badges/declared/npm/example-${index}.svg`);
  }
});

test("Mizzen renders the declaration counts and pinned links on the directory page", {
  skip: !process.env.EBB_SITE_TOOLS,
}, async (t) => {
  const tools = process.env.EBB_SITE_TOOLS!;
  const temp = await mkdtemp(join(tmpdir(), "ebb-declaration-count-site-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const site = join(temp, "docs");
  const out = join(temp, "site");
  const records = join(site, "_data", "site-records");
  await cp("tests/fixtures/declared-directory", site, { recursive: true });
  await mkdir(records, { recursive: true });
  await writeDeclarationDirectory(records, entries, "2026.12.05");
  const source = await readFile("docs/declared.md", "utf8");
  await writeFile(join(site, "index.md"), source.split("## Submit a package")[0]!);
  const config = await readFile(join(site, "mizzen.yml"), "utf8");
  await writeFile(
    join(site, "mizzen.yml"),
    config.replace("_data/declarations.json", "_data/site-records/declarations.json"),
  );
  execFileSync(
    join(tools, ".bin", "mizzen"),
    ["build", site, "--theme", join(tools, "@velella/lateen"), "--out", out],
    {
      timeout: 30_000,
      stdio: "inherit",
    },
  );
  const html = await readFile(join(out, "declared", "index.html"), "utf8");
  assert.match(
    html,
    /The directory lists <strong>11<\/strong> reviewed projects, including <strong>10<\/strong> outside Velella\./u,
  );
  assert.ok(html.includes(`href="${entries[10]!.source}"`));
  assert.ok(html.includes('href="/ebb/api/v1/badges/declared/npm/example-10.svg"'));
});
