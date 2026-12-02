import assert from "node:assert/strict";
import test from "node:test";

import { exploreLifecycle, type ExplorerData } from "../tools/site-data/explorer.js";

const data: ExplorerData = {
  dataVersion: "2026.11.11",
  rules: [
    {
      id: "database.postgresql.end-of-life-14",
      purl: "pkg:generic/postgresql",
      vers: "vers:semver/>=14.0.0|<15.0.0",
      event: "scheduled-end-of-life",
      deadline: "2026-11-12",
      slug: "database-postgresql-end-of-life-14",
      source: "https://www.postgresql.org/support/versioning/",
      versionRule: true,
    },
  ],
};

test("Explorer matches a purl and optional version and links to the rule and evidence", () => {
  const expected = {
    status: "ok",
    message: "1 matching rule in signed data 2026.11.11.",
    records: [
      {
        Rule: "database.postgresql.end-of-life-14",
        Event: "scheduled-end-of-life",
        "Affected versions": "vers:semver/>=14.0.0|<15.0.0",
        "Lifecycle date": "2026-11-12",
        link: "/ebb/rules/database-postgresql-end-of-life-14/",
        source: "https://www.postgresql.org/support/versioning/",
      },
    ],
  };
  assert.deepEqual(exploreLifecycle("pkg:generic/postgresql", data), expected);
  assert.deepEqual(exploreLifecycle(" pkg:generic/postgresql@14.8.0 ", data), expected);
  assert.deepEqual(exploreLifecycle("pkg:generic/postgresql v14.8.0", data), expected);
});

test("Explorer distinguishes invalid input, an unknown identity, and a known version outside the range", () => {
  assert.equal(exploreLifecycle("postgresql", data).status, "error");
  assert.equal(exploreLifecycle("pkg:generic/postgresql@14.8.0 15.0.0", data).status, "error");
  assert.match(exploreLifecycle("pkg:generic/unknown", data).message, /^No rules for /);
  const outside = exploreLifecycle("pkg:generic/postgresql@15.0.0", data);
  assert.equal(outside.status, "no-data");
  assert.match(outside.message, /^No rule matches /);
});
