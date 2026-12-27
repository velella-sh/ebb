import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { crawl, dumpRecords, readCohort, releaseLines } from "../../tools/importers/registry-crawl.js";
import { rankNames } from "../../tools/top-packages/build.js";
import { csvRows } from "../../tools/top-packages/dumps.js";
import { crawlRegistries, crawlSources } from "../../tools/top-packages/sources.js";

const temporary = () => mkdtempSync(join(tmpdir(), "ebb-registry-crawl-"));
const names = ["alpha", "beta", "gamma"];
const packument = (name: string) => ({
  "dist-tags": { latest: "2.0.0" },
  time: { "1.0.0": "2020-01-01T00:00:00.000Z", "1.1.0": "2021-01-01T00:00:00.000Z" },
  versions: {
    "1.0.0": {},
    "1.1.0": { dependencies: { [`${name}-dep`]: "^1" } },
    "2.0.0": { deprecated: "Use another package." },
  },
});

function npmRegistry(sequence: number, changed: string[] = []) {
  const requested: string[] = [];
  const request = (async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.host === "replicate.npmjs.com") {
      if (url.pathname !== "/_changes") return Response.json({ update_seq: sequence });
      return Response.json({ results: changed.map((id) => ({ id })), last_seq: sequence });
    }
    const name = url.pathname.slice(1);
    requested.push(name);
    return name === "gamma" ? new Response("", { status: 404 }) : Response.json(packument(name));
  }) as typeof fetch;
  return { request, requested };
}

const options = (request: typeof fetch) => ({ request, wait: async () => {}, now: new Date("2026-12-27T00:00:00Z") });
const output = (directory: string) => gunzipSync(readFileSync(join(directory, "npm.jsonl.gz"))).toString("utf8");

test("an interrupted crawl resumes to the same output as a full run", async () => {
  const full = temporary();
  await crawl("npm", names, full, options(npmRegistry(10).request));

  const resumed = temporary();
  const first = await crawl("npm", names, resumed, { ...options(npmRegistry(10).request), limit: 1 });
  assert.equal(first.complete, false);
  assert.equal(existsSync(join(resumed, "npm.jsonl.gz")), false);
  writeFileSync(join(resumed, "records.jsonl"), '{"name":"be', { flag: "a" });
  const registry = npmRegistry(10);
  const second = await crawl("npm", names, resumed, { ...options(registry.request), now: new Date("2027-01-01") });
  assert.equal(second.complete, true);
  assert.deepEqual(registry.requested.sort(), ["beta", "gamma"]);
  assert.equal(output(resumed), output(full));

  const [alpha, , gamma] = output(full)
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(alpha.marker, { kind: "deprecated" });
  assert.deepEqual(alpha.lines["1"], { version: "1.1.0", dependencies: { "alpha-dep": "^1" } });
  assert.deepEqual(alpha.versions[2], ["2.0.0", null]);
  assert.equal(gamma.missing, true);
});

test("a refresh reads only the packages the change feed names", async () => {
  const directory = temporary();
  await crawl("npm", names, directory, options(npmRegistry(10).request));
  const registry = npmRegistry(20, ["beta", "unrelated"]);
  await crawl("npm", names, directory, { ...options(registry.request), now: new Date("2027-01-03") });
  assert.deepEqual(registry.requested, ["beta"]);
});

test("a release line keeps its newest stable version", () => {
  const releases = ["0.1.0", "0.1.1", "0.2.0", "1.0.0", "1.2.0-rc.1", "junk"].map((version) => ({
    version,
    date: null,
  }));
  assert.deepEqual(Object.fromEntries(releaseLines("npm", releases)), { "0.1": "0.1.1", "0.2": "0.2.0", 1: "1.0.0" });
});

test("both database dumps give dates, yanks and runtime dependencies", async () => {
  const directory = temporary();
  const copy = (table: string, columns: string, rows: string[][]) =>
    `COPY public.${table} (${columns}) FROM stdin;\n${rows.map((row) => row.join("\t")).join("\n")}\n\\.\n`;
  const sql = join(directory, "dump.sql");
  writeFileSync(
    sql,
    copy("dependencies", "requirements, rubygem_id, version_id, scope, unresolved_name", [
      [">= 1", "2", "10", "runtime", "\\N"],
      [">= 2", "2", "10", "development", "\\N"],
    ]) +
      copy("rubygems", "id, name", [
        ["1", "rails"],
        ["2", "rack"],
      ]) +
      copy("versions", "id, rubygem_id, number, created_at, indexed, platform", [
        ["10", "1", "7.0.0", "2022-01-01 10:00:00", "t", "ruby"],
      ]),
  );
  const [gem, absent] = await dumpRecords("rubygems", sql, ["rails", "absent"], "now");
  assert.deepEqual(gem?.versions, [["7.0.0", "2022-01-01T10:00:00.000Z"]]);
  assert.deepEqual(gem?.lines?.["7"]?.dependencies, { rack: ">= 1" });
  assert.equal(absent?.missing, true);

  writeFileSync(join(directory, "crates.csv"), 'id,name,readme\n1,serde,"a, ""quoted""\nreadme"\n2,dep,\n');
  writeFileSync(
    join(directory, "versions.csv"),
    "id,crate_id,num,created_at,yanked\n5,1,1.0.0,2020-01-01 00:00:00+00,t\n",
  );
  writeFileSync(join(directory, "dependencies.csv"), "version_id,crate_id,req,kind\n5,2,^1,0\n5,2,^2,1\n");
  const [crate] = await dumpRecords("crates", directory, ["serde"], "now");
  assert.deepEqual(crate?.versions, [["1.0.0", "2020-01-01T00:00:00.000Z", true]]);
  assert.deepEqual(crate?.marker, { kind: "yanked" });
});

test("CSV rows survive any chunk boundary", async () => {
  const text = 'a,b\n"x""\ny",2\n';
  const rows = [];
  for await (const row of csvRows(
    (async function* () {
      yield* text;
    })(),
  ))
    rows.push(row);
  assert.deepEqual(rows, [{ a: 'x"\ny', b: "2" }]);
});

test("the committed cohort matches every target and every source has recorded terms", async () => {
  const cohort = await readCohort();
  const document = readFileSync("docs/registry-crawl.md", "utf8");
  for (const registry of crawlRegistries) {
    const source = crawlSources[registry];
    assert.equal(cohort[registry].length, source.target, registry);
    assert.equal(new Set(cohort[registry]).size, source.target, registry);
    assert.ok(source.requestsPerSecond > 0);
    assert.ok(document.includes(source.terms), `${registry} terms are not documented`);
  }
  assert.deepEqual(
    rankNames(
      [
        ["b", 1],
        ["a", 1],
        ["c", 2],
      ],
      3,
    ),
    ["c", "a", "b"],
  );
});
