import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { check } from "../../src/check.js";
import { osvLines } from "../../src/data-update/osv-lines.js";
import type { RegistryV2 } from "../../src/registry.js";
import { lineSnapshot, readStdlib } from "../../tools/importers/osv-lines.js";
import { generateSiteData } from "../../tools/site-data/generate.js";
import { writeSitePages } from "../../tools/site-data/pages.js";

const { rules }: RegistryV2 = JSON.parse(await readFile("registry/go.json", "utf8"));
const recording: Awaited<ReturnType<typeof readStdlib>> = JSON.parse(
  await readFile("tests/fixtures/osv-lines.json", "utf8"),
);

test("recorded OSV lines agree with the reader and public release line claims", async (t) => {
  const replay = await readStdlib({
    now: new Date(recording.observedAt),
    fetchText: async () => JSON.stringify({ vulns: recording.advisories }),
  });
  const expected = lineSnapshot(rules, replay);
  assert.deepEqual(osvLines, expected);
  const from = await mkdtemp(join(tmpdir(), "osv-lines-"));
  t.after(() => rm(from, { recursive: true, force: true }));
  const out = join(from, "pages");
  const version = recording.observedAt.replaceAll("-", ".");
  await generateSiteData({ outDir: from, rules, dataVersion: version });
  await writeSitePages({ from, out, rules, version });
  const pages = JSON.parse(await readFile(join(out, "release-lines.json"), "utf8"));
  assert.equal(pages.filter((page: { osvObservedAt?: string }) => page.osvObservedAt).length, expected.length);
  for (const row of expected) {
    const page = pages.find((page: { ruleId: string }) => page.ruleId === row.ruleId);
    const version = row.vers.split(">=")[1]!.split("|")[0]!;
    const result = check("pkg:generic/golang", version).matches[0]!.unpatchedAfterEol!;
    assert.equal(page.unpatchedCount, row.ids.length);
    assert.equal(result.count, row.ids.length);
    assert.equal(page.osvSource, result.source);
    assert.equal(page.osvObservedAt, row.observedAt);
    assert.deepEqual(
      page.claims.unpatchedCount,
      row.ids.map((id) => ({ id, title: id, url: "https://osv.dev/vulnerability/" + id })),
    );
    assert.deepEqual(
      result.advisories,
      row.ids.map((id) => ({ id, url: "https://osv.dev/vulnerability/" + id })),
    );
    assert.equal(check("pkg:generic/golang", version, row.deadline).matches[0]!.unpatchedAfterEol, undefined);
  }
  assert.equal(check("pkg:generic/golang", "1.20.1").matches[0]!.unpatchedAfterEol, undefined);
});

test("weekly reader vectors distinguish dates, fixes, duplicates, withdrawals, zero and unsupported coverage", async () => {
  const rule = rules.find((rule) => rule.id === "go.runtime.end-of-support-1.24")!;
  const item = (id: number, fixed?: string, published = "2026-02-11", introduced = "0") => ({
    id: "GO-2026-" + id,
    published: published + "T12:00:00Z",
    affected: [
      {
        package: { ecosystem: "Go", name: "stdlib" },
        ranges: [{ type: "SEMVER", events: [{ introduced }, ...(fixed ? [{ fixed }] : [])] }],
      },
    ],
  });
  const now = new Date("2026-03-01");
  const pages = [
    {
      vulns: [
        item(1, "1.25.1"),
        item(2, "1.24.8"),
        item(3, undefined, "2026-02-10"),
        item(4, undefined, "2026-03-02"),
        item(5),
        item(6, undefined, undefined, "1.25.0-0"),
        { ...item(7), withdrawn: "2026-02-12" },
      ],
      next_page_token: "more",
    },
    { vulns: [item(1), item(5, "1.24.9"), item(8)] },
  ];
  const input = await readStdlib({
    now,
    fetchText: async (_, options) => JSON.stringify(pages[JSON.parse(options!.body!).page_token === "more" ? 1 : 0]),
  });
  assert.deepEqual(lineSnapshot([rule], input)[0]?.ids, ["GO-2026-1", "GO-2026-8"]);
  assert.deepEqual(lineSnapshot([rule], { ...input, advisories: [item(2, "1.24.8")] })[0]?.ids, []);
  assert.deepEqual(lineSnapshot([{ ...rule, purl: "pkg:generic/other" }], input), []);
  await assert.rejects(readStdlib({ now, fetchText: async () => "{}" }), /coverage/);
});
