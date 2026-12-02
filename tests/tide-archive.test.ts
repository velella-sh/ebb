import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const site = process.env.EBB_SITE_BUILT_HTML;
const tools = process.env.EBB_SITE_TOOLS;
const origin = "https://velella.sh";
const base = "/ebb";
const archive = "tide-report";
const december = "2026-12";
const decemberCard = `assets/${archive}/${december}/tide-card.png`;
const decemberCardDigest = "aaf0e286ec83693c00a2290ff11e5a19fd644253b521283cf4cb0a77adbe3e8e";
const decemberData = "https://github.com/velella-sh/ebb/releases/download/data-v2026.11.11";
const bundle = "ebb-data-2026.11.11.json";

async function checkDecember(built: string) {
  const page = await readFile(join(built, archive, december, "index.html"), "utf8");
  const canonical = `${origin}${base}/${archive}/${december}/`;
  assert.ok(page.includes(`<link rel="canonical" href="${canonical}"`));
  assert.ok(page.includes("As of 2026-12-01 UTC"));
  assert.ok(page.includes("EKS 1.34 cluster is scheduled to leave standard support"));
  for (const artifact of [bundle, `${bundle}.sigstore.json`, "release-log.jsonl", "release-log.jsonl.sigstore.json"]) {
    assert.ok(page.includes(`href="${decemberData}/${artifact}"`), artifact);
  }
  const image = `${origin}${base}/${decemberCard}`;
  assert.ok(page.includes(`property="og:image" content="${image}"`));
  assert.ok(page.includes(`href="${image}"`));
  const card = await readFile(join(built, decemberCard));
  assert.equal(createHash("sha256").update(card).digest("hex"), decemberCardDigest);
}

test("the built Tide archive links the reviewed December report and its permanent artifacts", {
  skip: !site,
}, async () => {
  assert.ok(site);
  const index = await readFile(join(site, archive, "index.html"), "utf8");
  assert.ok(index.includes(`href="${origin}${base}/${archive}/${december}/"`));
  await checkDecember(site);
});

test("adding a newer Tide fixture period preserves the previous report and its files", { skip: !tools }, async () => {
  assert.ok(tools);
  const temp = await mkdtemp(join(tmpdir(), "ebb-tide-archive-"));
  try {
    const source = join(temp, "docs");
    const out = join(temp, "site");
    await mkdir(source);
    // Build the real archive pages with an additional fixture, without changing production content.
    await cp("docs/tide-report", join(source, archive), { recursive: true });
    await cp("docs/assets/tide-report", join(source, "assets", archive), { recursive: true });
    await writeFile(join(source, "mizzen.yml"), `title: Ebb\nurl: ${origin}\nbase: ${base}\n`);

    const latest = "2099-01";
    const latestPath = `${base}/${archive}/${latest}/`;
    const latestCard = `assets/${archive}/${latest}/tide-card.png`;
    const latestData = `assets/${archive}/${latest}/data.json`;
    const latestAssetDir = join(source, "assets", archive, latest);
    await mkdir(latestAssetDir);
    await cp(join(source, decemberCard), join(source, latestCard));
    await writeFile(join(source, latestData), JSON.stringify({ fixture: latest }));
    await writeFile(
      join(source, archive, `${latest}.md`),
      `---\ntitle: Fixture Tide report\npermalink: /${archive}/${latest}/\nimage: ${base}/${latestCard}\n---\n\n` +
        `[Data](${origin}${base}/${latestData}) · [Share card](${origin}${base}/${latestCard})\n`,
    );
    const index = await readFile("docs/tide-report.md", "utf8");
    await writeFile(
      join(source, "tide-report.md"),
      index.replace("## Report archive\n\n", `## Report archive\n\n- [Fixture Tide report](${origin}${latestPath})\n`),
    );

    execFileSync(join(tools, ".bin", "mizzen"), [
      "build",
      source,
      "--theme",
      join(tools, "@velella/lateen"),
      "--out",
      out,
    ]);
    const updatedIndex = await readFile(join(out, archive, "index.html"), "utf8");
    const latestLink = updatedIndex.indexOf(`href="${origin}${latestPath}"`);
    const priorLink = updatedIndex.indexOf(`href="${origin}${base}/${archive}/${december}/"`);
    assert.ok(latestLink >= 0 && priorLink > latestLink, "the newer period precedes the retained prior period");
    await checkDecember(out);

    const latestPage = await readFile(join(out, archive, latest, "index.html"), "utf8");
    assert.ok(latestPage.includes(`href="${origin}${base}/${latestData}"`));
    assert.ok(latestPage.includes(`href="${origin}${base}/${latestCard}"`));
    assert.equal(await readFile(join(out, latestData), "utf8"), JSON.stringify({ fixture: latest }));
    assert.equal((await readFile(join(out, latestCard))).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
