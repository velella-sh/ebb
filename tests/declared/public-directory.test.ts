import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { purlToApiPath } from "../../src/api.js";
import { verify } from "../../src/verify.js";
import { readDeclarationIndex } from "../../tools/importers/declared-index.js";
import { declarationCounts } from "../../tools/site-data/declarations.js";

const repository = "velella-sh/ebb";
const site = "https://velella.sh/ebb";

async function publicResponse(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, url);
  return response;
}

test("the latest signed release and public badges prove at least ten external projects", {
  skip: process.env.EBB_TEST_DECLARED_PUBLIC !== "1",
  timeout: 180_000,
}, async (t) => {
  const releaseList: { tagName: string }[] = JSON.parse(
    execFileSync(
      "gh",
      [
        "release",
        "list",
        "--repo",
        repository,
        "--exclude-drafts",
        "--exclude-pre-releases",
        "--limit",
        "100",
        "--json",
        "tagName",
      ],
      { encoding: "utf8" },
    ),
  );
  const tag = releaseList
    .map(({ tagName }) => tagName)
    .filter((name) => /^data-v\d{4}\.\d{2}\.\d{2}(?:\.[1-9]\d*)?$/u.test(name))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
  assert.ok(tag, "published data release");
  const work = await mkdtemp(join(tmpdir(), "ebb-public-declarations-"));
  t.after(() => rm(work, { recursive: true, force: true }));
  const version = tag.slice("data-v".length);
  const filename = `ebb-data-${version}.json`;
  execFileSync("gh", [
    "release",
    "download",
    tag,
    "--repo",
    repository,
    "--dir",
    work,
    "--pattern",
    filename,
    "--pattern",
    `${filename}.sigstore.json`,
  ]);
  const [bytes, signature] = await Promise.all([
    readFile(join(work, filename)),
    readFile(join(work, `${filename}.sigstore.json`), "utf8"),
  ]);
  assert.equal(verify(bytes, signature).bundle.manifest.version, version);
  const sha = execFileSync("gh", ["api", `repos/${repository}/commits/${tag}`, "--jq", ".sha"], {
    encoding: "utf8",
  }).trim();
  assert.match(sha, /^[a-f0-9]{40}$/u);
  const index = await publicResponse(`https://raw.githubusercontent.com/${repository}/${sha}/registry/declared.json`);
  const indexPath = join(work, "declared.json");
  await writeFile(indexPath, await index.text());
  const entries = await readDeclarationIndex(process.cwd(), indexPath);
  const counts = declarationCounts(entries);
  assert.ok(counts.external >= 10, `only ${counts.external} valid external projects in ${tag}`);
  const page = await (await publicResponse(`${site}/declared/`)).text();
  assert.ok(
    page.includes(
      `The directory lists <strong>${counts.reviewed}</strong> reviewed projects, including <strong>${counts.external}</strong> outside Velella.`,
    ),
  );
  assert.ok(page.includes(`/ebb/data-releases/${version}/`));
  for (const { component, source } of entries.filter((entry) => entry.validation === "valid")) {
    assert.ok(page.includes(`href="${source}"`), source);
    const path = `/api/v1/badges/declared/${purlToApiPath(component).replace(/\.json$/u, ".svg")}`;
    assert.ok(page.includes(`href="/ebb${path}"`), component);
    const badge = await publicResponse(`${site}${path}`);
    assert.match(badge.headers.get("content-type") ?? "", /^image\/svg\+xml\b/u);
    assert.match(await badge.text(), /lifecycle: declared/u);
  }
});
