import { toolWorkspace } from "../tool-workspace.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { apply, readCandidates, additionalNames } from "../../tools/gap-discovery/apply.js";
import { observe } from "../../tools/gap-discovery/observe.js";
import { route } from "../../tools/gap-discovery/route.js";
import { weeklyOutcomes } from "../../tools/coverage/gaps.js";
import { check, render, metrics } from "../../tools/gap-discovery/page.js";
const day = "2026-12-14";
const importer = "pypi-status";
const names = ["one", "two", "three", "four"];
const candidates = names.map((name) => ({ name, purl: "pkg:pypi/" + name, sources: { sample: 1 }, importer }));
test("only importer evidence closes a gap, replay is idempotent and failure counts are separate", () => {
  const initial = apply(candidates, [], [], day);
  assert.deepEqual(additionalNames(importer, initial), [...names].sort());
  const observed = observe(
    { importer, observedAt: day, observedPurls: ["pkg:pypi/two"], rules: [], notes: ["Skipped three: HTTP 404"] },
    initial,
  );
  const evidence = ["2026-12-15", "2026-12-16"].map((observedAt) => ({ ...observed, observedAt }));
  const result = apply(
    candidates,
    initial,
    [observed, observed, ...evidence, { importer, observedAt: "2026-12-17", outcomes: { "pkg:pypi/one": "drafted" } }],
    "2026-12-19",
  );
  assert.deepEqual(weeklyOutcomes(day, result, []), {
    week: day,
    routed: 4,
    closed: 2,
    drafted: 1,
    noEvent: 1,
    failing: 1,
    unmatched: 0,
  });
  assert.equal(result.find((row) => row.name === "four")?.outcome, "pending");
  assert.deepEqual(additionalNames(importer, apply([], result, [], day)), []);
  assert.equal(weeklyOutcomes("2026-12-21", result, []).closed, 0);
});
test("a replayed run closes gaps with evidence, stops resending them and a second run changes nothing", () => {
  const initial = apply(candidates, [], [], day);
  const run = "https://github.com/velella-sh/ebb/actions/runs/1";
  const observed = observe(
    {
      importer,
      observedAt: day,
      observedPurls: ["pkg:pypi/two"],
      rules: [{ purl: "pkg:pypi/one" } as never],
      notes: ["Skipped three: HTTP 404"],
    },
    initial,
    run,
  );
  const first = apply(candidates, initial, [observed], day);
  assert.equal(first.find((row) => row.name === "two")?.run, run);
  assert.equal(first.find((row) => row.name === "three")?.reason, "Skipped three: HTTP 404");
  assert.deepEqual(additionalNames(importer, first), ["four", "one", "three"]);
  assert.deepEqual(apply(candidates, first, [observed], day), first);
});

test("committed active lists replay manifest thresholds and published counts", (t) => {
  const tracked = readCandidates();
  assert.ok(tracked.length);
  for (const row of tracked.filter((r) => r.active)) {
    const actual = route({ purl: row.purl, sources: row.sources }, row.downloads);
    assert.ok("importer" in actual && actual.importer === row.importer && actual.name === row.name, row.purl);
  }
  const { weekly } = JSON.parse(readFileSync(metrics, "utf8"));
  assert.ok(readFileSync("docs/gaps.md", "utf8").includes(render(weekly)));
  const table = render(weekly)
    .split("\n")
    .filter((line) => line.startsWith("| ") && !line.startsWith("| ---"))
    .map((line) => "<tr><td>" + line.slice(2, -2).split(" | ").join("</td><td>") + "</td></tr>")
    .join("");
  const html = "<table>" + table + "</table>" + render(weekly);
  const { write, run } = toolWorkspace(t);
  write(metrics, JSON.stringify({ weekly }));
  write("offline.mjs", "globalThis.fetch=async()=>new Response(" + JSON.stringify(html) + ");");
  const published = run("gap-discovery/page");
  assert.equal(published.status, 0, published.stderr);
  check(html, weekly);
  assert.throws(() => check(html.replace("Routed", "Missing"), weekly));
});

test("the scheduled Rust importer checks added names and returns draft and no-event evidence", async () => {
  const { rustUnmaintainedImporter } = await import("../../tools/importers/rust-2.js");
  const rows = apply(
    ["first", "second"].map((name) => ({
      purl: "pkg:cargo/" + name,
      name,
      importer: "rust-2",
      sources: { sample: 1 },
    })),
    [],
    [],
    day,
  );
  const selected = additionalNames("rust-2", rows);
  const result = await rustUnmaintainedImporter([], selected).import({
    now: new Date(day),
    async fetchText(url) {
      const name = url.split("/").at(-1);
      return JSON.stringify({ name, vers: "1.0.0", cksum: "a".repeat(64), yanked: name === "first" });
    },
  });
  assert.deepEqual(
    result.rules.map((rule) => rule.purl),
    ["pkg:cargo/first"],
  );
  assert.deepEqual(result.observedPurls, ["pkg:cargo/first", "pkg:cargo/second"]);
});
