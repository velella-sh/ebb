import assert from "node:assert/strict";
import test from "node:test";
import { bumpManifests, nextPatch, nextRelease, releaseNotes } from "../../tools/release/prepare.js";

const manifests = {
  "package.json": JSON.stringify({ name: "x", version: "0.2.4" }),
  "jsr.json": JSON.stringify({ name: "x", version: "0.2.4" }),
  "server.json": JSON.stringify({ version: "0.2.4", packages: [{ registryType: "npm", version: "0.2.4" }] }),
};

test("bumps exactly 0.0.1", () => {
  assert.equal(nextPatch("0.2.4"), "0.2.5");
  assert.equal(nextPatch("0.2.9"), "0.2.10");
  assert.equal(nextRelease("0.2.10"), "0.3.0");
  assert.equal(nextRelease("0.3.0"), "0.3.1");
  assert.throws(() => nextRelease("0.3.0-rc.1"));
  assert.throws(() => bumpManifests(manifests, "0.2.4", "0.3.0"), /more than 0\.0\.1/);
  assert.throws(
    () => bumpManifests({ ...manifests, "package.json": '{"version":"0.2.10"}' }, "0.2.10", "0.2.11"),
    /more than 0\.0\.1/,
  );
  assert.equal(
    JSON.parse(
      bumpManifests(
        {
          "package.json": '{"version":"0.2.10"}',
          "jsr.json": '{"version":"0.2.10"}',
          "server.json": '{"version":"0.2.10","packages":[{"registryType":"npm","version":"0.2.10"}]}',
        },
        "0.2.10",
        "0.3.0",
      )["package.json"],
    ).version,
    "0.3.0",
  );
});

test("updates all three manifests and the server package entry", () => {
  const out = bumpManifests(manifests, "0.2.4", "0.2.5");
  assert.equal(JSON.parse(out["package.json"]).version, "0.2.5");
  assert.equal(JSON.parse(out["jsr.json"]).version, "0.2.5");
  const server = JSON.parse(out["server.json"]);
  assert.equal(server.version, "0.2.5");
  assert.equal(server.packages[0].version, "0.2.5");
});

test("refuses manifests that already disagree", () => {
  assert.throws(
    () => bumpManifests({ ...manifests, "jsr.json": '{"version":"0.2.3"}' }, "0.2.4", "0.2.5"),
    /jsr\.json/,
  );
});

test("notes list merged pull requests and the data changelog", () => {
  const notes = releaseNotes(
    "0.2.5",
    [
      { number: 9, title: "B", author: "b" },
      { number: 3, title: "A" },
    ],
    "1 added.",
  );
  assert.ok(notes.indexOf("(#3)") < notes.indexOf("(#9) by @b"));
  assert.match(notes, /### Data changelog\n\n1 added\./);
  assert.match(releaseNotes("0.2.5", [], ""), /No pull requests[\s\S]*No lifecycle data changes/);
});
