import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExpectedRuntime } from "../../tools/coverage/runtimes.js";
import { checkReleaseLines } from "../../tools/rule-checks/release-lines.js";

const expected: ExpectedRuntime = {
  runtime: "postgresql",
  purl: "pkg:generic/postgresql",
  registry: "database.json",
  officialImage: { purl: "pkg:docker/library/postgres", registry: "container.json" },
  scheduleUrl: "https://www.postgresql.org/support/versioning/",
  reviewedAt: "2026-12-05",
  sources: [],
  lines: [
    {
      id: "11",
      sampleVersion: "11.0.0",
      lineVers: "vers:semver/>=11.0.0|<12.0.0",
      status: "ended",
      end: { date: "2023-11-09", precision: "day" },
    },
    {
      id: "12",
      sampleVersion: "12.0.0",
      lineVers: "vers:semver/>=12.0.0|<13.0.0",
      status: "ended",
      end: { date: "2024-11-21", precision: "day" },
    },
    {
      id: "13",
      sampleVersion: "13.0.0",
      lineVers: "vers:semver/>=13.0.0|<14.0.0",
      status: "policy",
    },
  ],
};

const grouped = {
  id: "container.postgres.older",
  purl: "pkg:docker/library/postgres",
  event: "end-of-life",
  vers: "vers:semver/<14.0.0",
};

function check(rule: Record<string, unknown> & { id: string }, before?: typeof grouped) {
  return checkReleaseLines({ file: "container.json", rule, before }, [expected]);
}

test("requires dates for evidenced lines only and reports changes as warnings", () => {
  assert.deepEqual(check({ ...grouped, "x-release-line-deadlines": { "11": "2023-11-09", "12": "2024-11-21" } }), {
    issues: [],
    warnings: [],
  });
  const missing = { ...grouped, "x-release-line-deadlines": { "11": "2023-11-09" } };
  assert.match(check(missing).issues[0]?.message ?? "", /missing line dates for 12$/);
  assert.equal(check(missing, grouped).issues.length, 0);
  assert.equal(check(missing, grouped).warnings.length, 1);
  assert.equal(check({ ...grouped, vers: "vers:semver/>=12.0.0|<13.0.0" }).issues.length, 0);
  assert.equal(check({ ...grouped, purl: "pkg:docker/library/other" }).issues.length, 0);
});

test("uses canonical registry keys for a vendor label with a leading zero", () => {
  const { officialImage: _oldImage, ...base } = expected;
  const ubuntu: ExpectedRuntime = {
    ...base,
    purl: "pkg:generic/ubuntu",
    lines: [
      {
        id: "18.04",
        sampleVersion: "18.4.0",
        lineVers: "vers:semver/>=18.4.0|<18.5.0",
        status: "ended",
        end: { date: "2023-05-31", precision: "day" },
      },
      {
        id: "20.04",
        sampleVersion: "20.4.0",
        lineVers: "vers:semver/>=20.4.0|<20.5.0",
        status: "ended",
        end: { date: "2025-05-29", precision: "day" },
      },
    ],
  };
  const rule = {
    ...grouped,
    purl: ubuntu.purl,
    vers: "vers:semver/<21.0.0",
    "x-release-line-deadlines": { "18.4": "2023-05-31", "20.4": "2025-05-29" },
  };
  const result = checkReleaseLines({ file: "container.json", rule, before: undefined }, [ubuntu]);
  assert.deepEqual(result, { issues: [], warnings: [] });
});
