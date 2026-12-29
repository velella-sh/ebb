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
    "1.1.0": {
      dependencies: { [`${name}-dep`]: "^1", optional: "^1" },
      optionalDependencies: { optional: "^2" },
      peerDependencies: { peer: "^3" },
    },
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
  assert.deepEqual(alpha.lines["1"], { version: "1.1.0", dependencies: { "alpha-dep": "^1", optional: "^1" } });
  assert.deepEqual(alpha.resolution["1.0.0"], { requirements: {} });
  assert.deepEqual(alpha.resolution["1.1.0"], {
    requirements: { "alpha-dep": "^1" },
    omissions: [
      ["optional ^2", "npm-optional"],
      ["peer ^3", "npm-peer"],
    ],
  });
  assert.deepEqual(alpha.versions[2], ["2.0.0", null]);
  assert.equal(gamma.missing, true);
});

test("one refused package is left for the next run, and a long cooldown stops the crawl", async () => {
  const refuse = (retryAfter?: string) => {
    const registry = npmRegistry(10);
    return ((input, init) =>
      String(input).endsWith("/alpha")
        ? Promise.resolve(
            new Response("", { status: 429, ...(retryAfter && { headers: { "retry-after": retryAfter } }) }),
          )
        : registry.request(input, init)) as typeof fetch;
  };
  // npm's five minutes for a very large package are waited out, then the package is read.
  let refused = false;
  const registry = npmRegistry(10);
  const once = ((input, init) => {
    if (!String(input).endsWith("/alpha") || refused) return registry.request(input, init);
    refused = true;
    return Promise.resolve(new Response("", { status: 429, headers: { "retry-after": "300" } }));
  }) as typeof fetch;
  const waited: number[] = [];
  const read = await crawl("npm", names, temporary(), {
    ...options(once),
    wait: async (ms) => void waited.push(ms),
  });
  assert.deepEqual([read.complete, read.failed], [true, 0]);
  assert.ok(waited.includes(300_000));
  const summary = await crawl("npm", names, temporary(), options(refuse()));
  assert.deepEqual([summary.complete, summary.failed], [true, 1]);
  await assert.rejects(crawl("npm", names, temporary(), options(refuse("3600"))), /cooldown|HTTP 429/u);
});

test("a refresh reads only the packages the change feed names", async () => {
  const directory = temporary();
  await crawl("npm", names, directory, options(npmRegistry(10).request));
  const registry = npmRegistry(20, ["beta", "unrelated"]);
  await crawl("npm", names, directory, { ...options(registry.request), now: new Date("2027-01-03") });
  assert.deepEqual(registry.requested, ["beta"]);
});

test("the npm refresh backfills cached releases without historical requirements", async () => {
  const directory = temporary();
  await crawl("npm", names, directory, options(npmRegistry(10).request));
  const records = join(directory, "records.jsonl");
  const prior = readFileSync(records, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  delete prior.find(({ name }) => name === "alpha").resolution;
  writeFileSync(records, prior.map((row) => JSON.stringify(row)).join("\n") + "\n");
  const registry = npmRegistry(20);
  await crawl("npm", names, directory, { ...options(registry.request), now: new Date("2027-01-03") });
  assert.deepEqual(registry.requested, ["alpha"]);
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

test("the crates dump projects each release's default feature dependencies", async () => {
  const directory = temporary();
  writeFileSync(join(directory, "crates.csv"), "id,name\n1,root\n2,enabled\n3,inactive\n4,targeted\n5,custom\n");
  writeFileSync(
    join(directory, "versions.csv"),
    'id,crate_id,num,created_at,yanked,features\n1,1,1.0.0,2020-01-01 00:00:00+00,f,"{""default"":[""nested""],""nested"":[""dep:alias""]}"\n',
  );
  writeFileSync(
    join(directory, "dependencies.csv"),
    "version_id,crate_id,req,kind,optional,explicit_name,target,default_features,features\n" +
      "1,2,^1,0,t,alias,,t,{}\n1,3,^1,0,t,,,t,{}\n1,4,^1,0,f,,cfg(windows),t,{}\n1,5,^1,0,f,,,f,{}\n",
  );
  const [record] = await dumpRecords("crates", directory, ["root"], "now");
  const { cargo, ...projection } = record!.resolution!["1.0.0"]!;
  assert.deepEqual(cargo, {
    features: { default: ["nested"], nested: ["dep:alias"] },
    dependencies: [
      ["custom", "^1", "", false, false, false, []],
      ["enabled", "^1", "alias", true, false, true, []],
      ["inactive", "^1", "", true, false, true, []],
      ["targeted", "^1", "", false, true, true, []],
    ],
  });
  assert.deepEqual(projection, {
    requirements: { custom: "^1", enabled: "^1" },
    omissions: [
      ["inactive ^1", "cargo-optional"],
      ["targeted ^1", "cargo-target"],
      ["custom ^1", "cargo-custom-features"],
    ],
  });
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
