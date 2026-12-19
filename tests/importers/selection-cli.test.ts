import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { toolWorkspace } from "../tool-workspace.js";
import { actionSelectionPath } from "../../tools/importers/selection/actions-top.js";

test("the action selector includes tracked repositories and passes its archived list to coverage", (t) => {
  const { env, write, read, run } = toolWorkspace(t);
  const fixture = readFileSync("tests/fixtures/archived-actions/selection.json", "utf8");
  write(
    "registry/github-actions.json",
    JSON.stringify({
      rules: [{ purl: "pkg:github/actions-rs/toolchain", vers: "vers:semver/*", event: "end-of-life" }],
    }),
  );
  write(
    "tools/coverage/expected/github-actions-inventory.json",
    JSON.stringify({ actions: { "actions/checkout": {}, "actions/runner-images": {} } }),
  );
  write("tools/importers/selection/runner-announcements.json", '{"rows":[]}');
  write(
    "offline.mjs",
    `const fixture=${fixture};
 globalThis.fetch=async url=>{
 if(String(url).endsWith("/graphql"))return Response.json(fixture.contents);
 const topic=new URL(url).searchParams.get("q").split(" ")[0].slice(6);
 return Response.json(fixture.queries[topic].response);
 };`,
  );
  const selector = "importers/selection/actions-top";
  assert.match(run(selector).stderr, /authentication/);
  env.GH_TOKEN = "fixture";
  const selection = run(selector);
  assert.equal(selection.status, 0, selection.stderr);
  assert.deepEqual(JSON.parse(read(actionSelectionPath)).archived, [
    "actions-rs/toolchain",
    "actions/upload-release-asset",
  ]);
  const report = run("coverage/actions-archived", "report");
  assert.equal(report.status, 0, report.stderr);
  const { actions } = JSON.parse(read("report"));
  assert.equal(actions.archived, 2);
  assert.equal(actions.covered, 1);
});

test("PyPI refresh keeps the previous observation when the pinned bytes are unchanged", (t) => {
  const { write, read, run } = toolWorkspace(t);
  write(
    "offline.mjs",
    `globalThis.fetch=async url=>Response.json(String(url).includes("/commits?")
 ?[{sha:"a".repeat(40),commit:{committer:{date:"2026-12-01T00:00:00Z"}}}]
 :{rows:Array.from({length:15000},(_,i)=>({project:"Project_"+i}))});`,
  );
  const refresh = () => run("importers/selection/pypi-top", "selection.json");
  const result = refresh();
  assert.equal(result.status, 0, result.stderr);
  const snapshot = JSON.parse(read("selection.json"));
  assert.equal(snapshot.names.length, 15000);
  assert.equal(snapshot.names[0], "project-0");
  snapshot.fetchedAt = "2026-12-02T00:00:00Z";
  write("selection.json", JSON.stringify(snapshot));
  assert.equal(refresh().status, 0);
  assert.equal(JSON.parse(read("selection.json")).fetchedAt, snapshot.fetchedAt);
});

test("Packagist refresh joins every page to the abandonment index", (t) => {
  const { write, read, run } = toolWorkspace(t);
  write(
    "offline.mjs",
    `
 const names=Array.from({length:5000},(_,i)=>"org/pkg"+i);
 globalThis.setTimeout=callback=>setImmediate(callback);
 globalThis.fetch=async url=>{
 const page=Number(new URL(url).searchParams.get("page")??1);
 if(String(url).includes("list.json"))return Response.json({packages:Object.fromEntries(names.map((name,i)=>[name,i===0?{abandoned:names[1]}:{}]))});
 return Response.json({packages:names.slice((page-1)*100,page*100).map(name=>({name,downloads:10}))});
 };`,
  );
  const result = run("importers/selection/packagist-top", "selection.json");
  assert.equal(result.status, 0, result.stderr);
  const selection = JSON.parse(read("selection.json"));
  assert.equal(selection.names.at(-1), "org/pkg4999");
  assert.deepEqual(selection.abandoned, { "org/pkg0": { replacement: "org/pkg1", kind: "package" } });
});

test("a completed PyPI audit resumes without querying any project", (t) => {
  const { write, read, run } = toolWorkspace(t);
  const path = "tools/importers/selection/pypi-top.json";
  const selection = readFileSync(path, "utf8");
  write(path, selection);
  const { names, sha256 } = JSON.parse(selection);
  const observations = names.map((name: string) => ({ name, status: "active" }));
  write("audit.json", JSON.stringify({ date: "2026-12-01", selectionSha256: sha256, observations }));
  write("offline.mjs", "globalThis.fetch=()=>process.exit(99);");
  const result = run("importers/pypi-audit", "audit.json");
  assert.equal(result.status, 0, result.stderr);
  const audit = JSON.parse(read("audit.json"));
  assert.equal(audit.selection.count, names.length);
  assert.deepEqual(audit.observations, observations);
});
