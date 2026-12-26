import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, delimiter, resolve } from "node:path";
import { test, after, before, describe } from "node:test";
import { type RegistryV2Rule } from "../src/registry.js";
import { captureBody, evidenceReader, liveUnderArchives, verifyRefresh } from "../tools/sources/refresh-evidence.js";
import { withdrawalAttempt } from "../tools/sources/refresh-retirement.js";
import { deadlineQueue } from "../tools/rules/deadline-queue.js";
import { selectReviews } from "../tools/sources/reverify.js";
import { gateVersion } from "../tools/rule-checks/gates.js";
import { spawnSync } from "node:child_process";

const day = "2026-12-09";
const oldDay = "2026-12-08";
const url = "https://registry.npmjs.org/ebb-refresh-fixture";
const archiveUrl = `https://web.archive.org/web/20261208123456/${url}`;

const npmRule: RegistryV2Rule = {
  id: "npm.package.ebb-refresh-fixture.deprecated",
  ecosystem: "npm",
  purl: "pkg:npm/ebb-refresh-fixture",
  vers: "vers:npm/1.0.0",
  event: "deprecated",
  title: "Recorded deprecation of the fixture",
  summary: "The npm registry reports a package-wide deprecation.",
  severity: "low",
  confidence: "likely",
  confidenceNote: "The archived source had not been checked.",
  sources: [{ title: "npm registry", url, archiveUrl, archivedAt: oldDay, accessedAt: oldDay }],
  provenance: { observedAt: oldDay, reviewedAt: oldDay, reviewer: "fixture", method: "manual" },
};
const npmBody = (deprecated?: string) =>
  JSON.stringify({
    name: "ebb-refresh-fixture",
    ...(deprecated ? { deprecated } : {}),
    "dist-tags": { latest: "1.0.0" },
    versions: { "1.0.0": { name: "ebb-refresh-fixture", version: "1.0.0", ...(deprecated ? { deprecated } : {}) } },
  });

test("reverification prioritizes due dates and lets the remaining registry through after a failed attempt", () => {
  const oldest = { rule: npmRule, reviewDue: "2026-11-29" };
  const later = { rule: { ...npmRule, id: "later" }, reviewDue: "2026-12-31" };
  assert.deepEqual(selectReviews([later, oldest], {}, day, 1), [oldest]);
  assert.deepEqual(selectReviews([later, oldest], { [npmRule.id]: { day: oldDay } }, day, 1), [later]);
});

test("reverification advances past same-day results and retries unpublished changes on a later day", () => {
  const first = { rule: npmRule, reviewDue: "2026-12-09" };
  const second = { rule: { ...npmRule, id: "later" }, reviewDue: "2026-12-31" };
  const entries = [first, second];
  const tomorrow = "2026-12-10";
  const pending = { [npmRule.id]: { day, pending: true as const } };
  assert.deepEqual(selectReviews(entries, pending, day, 1), [second]);
  assert.deepEqual(selectReviews(entries, pending, tomorrow, 1), [first]);
  assert.deepEqual(selectReviews(entries, pending, tomorrow, 1, false), [second]);
  const published = { ...first, rule: { ...npmRule, provenance: { ...npmRule.provenance, reviewedAt: day } } };
  assert.deepEqual(selectReviews([published, second], pending, tomorrow, 1), [second]);
  const withdrawal = { [npmRule.id]: { day, withdrawal: "recorded-response-hash" } };
  assert.deepEqual(selectReviews(entries, withdrawal, day, 1), [second]);
  assert.deepEqual(selectReviews(entries, withdrawal, tomorrow, 1), [first]);
  assert.deepEqual(selectReviews(entries, withdrawal, tomorrow, 1, false), [first]);
});

test("the deadline queue lists dates within 90 days with their oldest confirmation", () => {
  const rule = (deadline: string, accessedAt: string): RegistryV2Rule => ({
    ...npmRule,
    id: deadline,
    deadline,
    sources: [{ ...npmRule.sources[0]!, accessedAt }],
  });
  const queue = deadlineQueue(
    [rule("2027-03-09", day), rule("2026-12-09", "2026-09-09"), rule("2027-03-10", day), rule("2026-12-08", day)],
    day,
  );
  assert.deepEqual(queue, [
    { id: "2026-12-09", deadline: "2026-12-09", lastConfirmed: "2026-09-09", confirmed: false },
    { id: "2027-03-09", deadline: "2027-03-09", lastConfirmed: day, confirmed: true },
  ]);
});

test("publisher parsers read the live body, never the old archive, during reverification", () => {
  const archived = captureBody(archiveUrl, "old", oldDay);
  const live = captureBody(url, "new", day);
  const captures = new Map([
    [url, live],
    [archiveUrl, archived],
  ]);
  assert.equal(liveUnderArchives(npmRule, captures).get(archiveUrl)?.body, "new");
  assert.equal(liveUnderArchives(npmRule, new Map([[archiveUrl, archived]])).has(archiveUrl), false);
});

test("PyPI evidence replay requests the official JSON status representation", async () => {
  const project = "https://pypi.org/simple/example/";
  const body = '{"name":"example","project-status":{"status":"archived"}}';
  const observe = evidenceReader(day, async (input, init) => {
    assert.equal(input, project);
    assert.equal(new Headers(init?.headers).get("Accept"), "application/vnd.pypi.simple.v1+json");
    return new Response(body);
  });
  assert.equal((await observe(project))?.body, body);
});

test("a withdrawal needs two different days and identical successful claim failures", () => {
  const first = captureBody(url, npmBody(), oldDay);
  const second = captureBody(url, npmBody(), day);
  const { attempt, retired } = withdrawalAttempt(npmRule, first, undefined, oldDay);
  assert.equal(retired, false);
  assert.equal(withdrawalAttempt(npmRule, second, attempt, day).retired, true);
  assert.equal(withdrawalAttempt(npmRule, first, attempt, oldDay).retired, false);
  assert.equal(withdrawalAttempt(npmRule, undefined, attempt, day).retired, false);
  assert.equal(withdrawalAttempt(npmRule, captureBody(url, "{}", day), attempt, day).retired, false);
  assert.equal(
    withdrawalAttempt(npmRule, captureBody(url, npmBody("Deprecated again"), day), attempt, day).retired,
    false,
  );
  assert.equal(withdrawalAttempt({ ...npmRule, deadline: oldDay }, second, attempt, day).retired, false);
});

test("a Packagist withdrawal needs the flag gone from Composer metadata on two days", () => {
  const record = "https://repo.packagist.org/p2/a/demo.json";
  const rule = {
    ...npmRule,
    purl: "pkg:composer/a/demo",
    vers: "vers:composer/*",
    sources: [
      { title: "page", url: "https://packagist.org/packages/a/demo", accessedAt: oldDay },
      { title: "metadata", url: record, accessedAt: oldDay },
    ],
  };
  const body = (abandoned?: string) => JSON.stringify({ packages: { "a/demo": [{ version: "1.0.0", abandoned }] } });
  const second = captureBody(record, body(), day);
  const { attempt } = withdrawalAttempt(rule, captureBody(record, body(), oldDay), undefined, oldDay);
  assert.equal(withdrawalAttempt(rule, second, attempt, day).retired, true);
  for (const other of [body("a/other"), "{}"])
    assert.equal(withdrawalAttempt(rule, captureBody(record, other, day), attempt, day).retired, false);
  const cited = { ...rule, sources: [...rule.sources, { title: "vendor", url, accessedAt: oldDay }] };
  assert.equal(withdrawalAttempt(cited, second, undefined, day).attempt.withdrawal, undefined);
});

test("refresh persists passing gates and preserves rule data when source evidence fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-reverify-"));
  try {
    await mkdir(join(root, "cases"));
    await mkdir(join(root, "registry"));
    const path = join(root, "registry/npm.json");
    await writeFile(
      path,
      JSON.stringify({
        schemaVersion: "ebb.registry.v2",
        ecosystem: "npm",
        rules: [npmRule],
      }),
    );
    await writeFile(
      join(root, "cases/npm.json"),
      JSON.stringify({
        cases: [
          { purl: npmRule.purl, version: "1.0.0", rules: [npmRule.id] },
          { purl: npmRule.purl, version: "2.0.0", rules: [] },
        ],
      }),
    );
    const before = await readFile(path, "utf8");
    const flag = npmBody("Use another package");
    const archive = captureBody(archiveUrl, flag, day);
    const held = await verifyRefresh(
      root,
      [structuredClone(npmRule)],
      day,
      new Map([
        [url, captureBody(url, npmBody(), day)],
        [archiveUrl, archive],
      ]),
    );
    assert.equal(held.passed, false);
    assert.equal(await readFile(path, "utf8"), before);
    const passed = await verifyRefresh(
      root,
      [structuredClone(npmRule)],
      day,
      new Map([
        [url, captureBody(url, flag, day)],
        [archiveUrl, archive],
      ]),
    );
    assert.equal(passed.passed, true, JSON.stringify(passed.gates));
    const updated = JSON.parse(await readFile(path, "utf8")).rules[0] as RegistryV2Rule;
    assert.equal(updated.provenance.reviewer, gateVersion);
    assert.equal(updated.confidence, "confirmed");
    assert.equal(updated.confidenceNote, undefined);
    assert.equal(updated.provenance.reviewedAt, day);
    assert.equal(updated.sources[0]?.accessedAt, day);
    assert.equal((await verifyRefresh(root, [updated], day, new Map(), false)).passed, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

describe("reverify edge cases", () => {
  const replayUrl = `https://web.archive.org/web/20261208123456id_/${url}`;
  const tool = resolve("dist/tools/sources/reverify.js");

  // The tool reads relative paths and fetches live evidence, so each run gets its own cwd and a stubbed fetch.
  let scratch: string;
  let preload: string;
  let stubBin: string;

  before(async () => {
    scratch = await mkdtemp(join(tmpdir(), "ebb-reverify-cli-"));
    // web.archive.org captures are read through curl, so the same fixtures answer a stub curl on PATH.
    stubBin = join(scratch, "bin");
    await mkdir(stubBin);
    await writeFile(
      join(stubBin, "curl"),
      `#!${process.execPath}
const map = JSON.parse(process.env.STUB_FETCH ?? "{}");
const target = process.argv[process.argv.length - 1];
const hit = map[target];
process.stdout.write((hit ? hit.body : "missing") + "\\n@@ebb-curl@@" + (hit ? (hit.status ?? 200) : 404) + " " + target);
`,
    );
    await chmod(join(stubBin, "curl"), 0o755);
    preload = join(scratch, "stub-fetch.mjs");
    await writeFile(
      preload,
      `const map = JSON.parse(process.env.STUB_FETCH ?? "{}");
globalThis.fetch = async (input) => {
  const key = typeof input === "string" ? input : input.url ?? String(input);
  const hit = map[key];
  if (!hit) return new Response("missing", { status: 404 });
  return new Response(hit.body, { status: hit.status ?? 200 });
};
`,
    );
  });

  after(async () => {
    await rm(scratch, { recursive: true, force: true });
  });

  let counter = 0;
  async function workspace(rules: RegistryV2Rule[] = [npmRule]) {
    const root = join(scratch, `run-${counter++}`);
    await mkdir(join(root, "registry"), { recursive: true });
    await mkdir(join(root, "cases"));
    await writeFile(
      join(root, "registry/npm.json"),
      JSON.stringify({ schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules }),
    );
    await writeFile(
      join(root, "cases/npm.json"),
      JSON.stringify({
        cases: [
          { purl: npmRule.purl, version: "1.0.0", rules: [npmRule.id] },
          { purl: npmRule.purl, version: "2.0.0", rules: [] },
        ],
      }),
    );
    await writeFile(join(root, "DATA-CHANGELOG.md"), "# Data changelog\n\n---\n\nHistory.\n");
    return root;
  }

  function reverify(root: string, args: string[], fetched: Record<string, { body: string; status?: number }>) {
    return spawnSync(process.execPath, ["--import", preload, tool, ...args], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${stubBin}${delimiter}${process.env.PATH ?? ""}`,
        STUB_FETCH: JSON.stringify(fetched),
      },
    });
  }

  const report = async (root: string) => JSON.parse(await readFile(join(root, "out/report.json"), "utf8"));
  const flagged = {
    [url]: { body: npmBody("Use another package") },
    [replayUrl]: { body: npmBody("Use another package") },
  };

  test("a due deadline whose source was removed is reported as unconfirmed", async () => {
    const sources = [{ ...npmRule.sources[0]!, accessedAt: "2026-09-01" }];
    const rule: RegistryV2Rule = { ...npmRule, deadline: "2027-01-15", sources };
    const root = await workspace([rule]);
    const run = reverify(root, ["--out", "out/report.json", "--day", day], {});
    assert.equal(run.status, 0, run.stderr);
    const [entry] = (await report(root)).unconfirmed;
    assert.equal(entry.id, rule.id);
    assert.equal(entry.result, "heal");
    assert.match(entry.reason, /removed or unreadable: https:\/\/registry\.npmjs\.org\/ebb-refresh-fixture/u);
  });

  test("invalid arguments are rejected before any evidence is read", async () => {
    const root = await workspace();
    for (const args of [
      [],
      ["--out", "out/report.json", "--day", "2026-13-40"],
      ["--out", "out/report.json", "--day", day, "--batch-size", "0"],
      ["--out", "out/report.json", "--day", day, "--rule", "missing.rule"],
      ["--out", "out/report.json", "--day", day, "--rule", npmRule.id, "--transitions"],
    ]) {
      const result = reverify(root, args, {});
      assert.notEqual(result.status, 0, args.join(" "));
      assert.match(result.stderr, /valid --out|eligible for reverification/);
    }
  });

  test("a confirmed live flag makes the rule eligible and --write refreshes its provenance", async () => {
    const root = await workspace();
    const dry = reverify(root, ["--out", "out/report.json", "--day", day, "--rule", npmRule.id], flagged);
    assert.equal(dry.status, 0, dry.stderr);
    const dryReport = await report(root);
    assert.equal(dryReport.counts.eligible, 1);
    assert.equal(dryReport.records[0].result, "eligible");
    assert.equal(dryReport.records[0].action, "reverify");
    assert.equal(dryReport.coverage.attempted, 1);
    assert.equal(dryReport.state[npmRule.id].pending, true);
    assert.equal(
      JSON.parse(await readFile(join(root, "registry/npm.json"), "utf8")).rules[0].provenance.reviewedAt,
      oldDay,
    );

    const written = reverify(root, ["--out", "out/report.json", "--day", day, "--batch-size", "5", "--write"], flagged);
    assert.equal(written.status, 0, written.stderr);
    assert.equal((await report(root)).counts.eligible, 1);
    const updated = JSON.parse(await readFile(join(root, "registry/npm.json"), "utf8")).rules[0] as RegistryV2Rule;
    assert.equal(updated.provenance.reviewedAt, day);
    assert.equal(updated.provenance.reviewer, gateVersion);
    assert.equal(updated.sources[0]?.accessedAt, day);
  });

  test("unreachable sources heal later and a missing flag is held", async () => {
    const root = await workspace();
    const unreachable = reverify(root, ["--out", "out/report.json", "--day", day], {});
    assert.equal(unreachable.status, 0, unreachable.stderr);
    const healed = await report(root);
    assert.equal(healed.counts.heal, 1);
    assert.equal(healed.records[0].result, "heal");
    assert.equal(healed.records[0].backfill, false);
    assert.equal(healed.overdue, 0);

    const cleared = reverify(root, ["--out", "out/report.json", "--day", day, "--rule", npmRule.id], {
      [url]: { body: npmBody() },
      [replayUrl]: { body: npmBody("Use another package") },
    });
    assert.equal(cleared.status, 0, cleared.stderr);
    const held = await report(root);
    assert.equal(held.counts.held, 1);
    assert.equal(held.records[0].result, "held");
    assert.ok(
      held.records[0].gates.some(
        ({ entry }: { entry: { check: string; result: string } }) =>
          entry.check === "claim-on-source" && entry.result === "fail",
      ),
    );
  });

  test("prior attempts and recorded gate failures shape the batch and report", async () => {
    const root = await workspace();
    await mkdir(join(root, "metrics/gates"), { recursive: true });
    await writeFile(join(root, "metrics/gates/failures.json"), JSON.stringify({ [npmRule.id]: ["archive-verified"] }));
    await writeFile(join(root, "prior.json"), JSON.stringify({ [npmRule.id]: { day: day } }));
    const skipped = reverify(root, ["--out", "out/report.json", "--day", day, "--prior", "prior.json"], flagged);
    assert.equal(skipped.status, 0, skipped.stderr);
    const none = await report(root);
    assert.deepEqual(none.records, []);
    assert.deepEqual(none.state, { [npmRule.id]: { day } });

    const missingPrior = reverify(root, ["--out", "out/report.json", "--day", day, "--prior", "absent.json"], {});
    assert.equal(missingPrior.status, 0, missingPrior.stderr);
    const record = (await report(root)).records[0];
    assert.equal(record.result, "heal");
    assert.equal(record.backfill, true);

    await writeFile(join(root, "prior.json"), "{broken");
    const broken = reverify(root, ["--out", "out/report.json", "--day", day, "--prior", "prior.json"], {});
    assert.notEqual(broken.status, 0);
    assert.match(broken.stderr, /JSON/);
  });

  test("two identical withdrawals on different days retire the rule with --write", async () => {
    const root = await workspace();
    const withdrawn = { [url]: { body: npmBody() }, [replayUrl]: { body: npmBody("Use another package") } };
    const first = reverify(root, ["--out", "out/report.json", "--day", oldDay, "--rule", npmRule.id], withdrawn);
    assert.equal(first.status, 0, first.stderr);
    const state = (await report(root)).state;
    assert.ok(state[npmRule.id].withdrawal);
    await writeFile(join(root, "prior.json"), JSON.stringify(state));

    const retire = reverify(
      root,
      ["--out", "out/report.json", "--day", day, "--rule", npmRule.id, "--prior", "prior.json", "--write"],
      withdrawn,
    );
    assert.equal(retire.status, 0, retire.stderr);
    const record = (await report(root)).records[0];
    assert.equal(record.action, "retire");
    assert.equal(record.result, "eligible");
    assert.deepEqual(JSON.parse(await readFile(join(root, "registry/npm.json"), "utf8")).rules, []);
    assert.deepEqual(
      JSON.parse(await readFile(join(root, "cases/npm.json"), "utf8")).cases.map(
        ({ rules }: { rules: string[] }) => rules,
      ),
      [[], []],
    );
    const changelog = await readFile(join(root, "DATA-CHANGELOG.md"), "utf8");
    assert.match(
      changelog,
      /## Automated lifecycle refreshes\n\n- \*\*Removed\*\* \[`npm\.package\.ebb-refresh-fixture\.deprecated`\]\(https:/,
    );
    assert.match(changelog, new RegExp(`withdrew the claim on ${oldDay} and ${day}`));
    const store = join(root, "metrics/refresh/retirements");
    assert.ok(
      (await readFile(join(store, (await import("node:fs")).readdirSync(store).find((name) => name.endsWith(".gz"))!)))
        .length > 0,
    );
  });

  test("a scheduled end of life whose date passed is replayed as a transition", async () => {
    const scheduled: RegistryV2Rule = { ...npmRule, event: "scheduled-end-of-life", deadline: oldDay };
    const root = await workspace([scheduled]);
    const result = reverify(root, ["--out", "out/report.json", "--day", day, "--transitions"], flagged);
    assert.equal(result.status, 0, result.stderr);
    const run = await report(root);
    assert.equal(run.records.length, 1);
    assert.equal(run.records[0].action, "transition");
    assert.ok(["eligible", "held", "heal"].includes(run.records[0].result));
    assert.deepEqual(run.state, {});
    const exclusive = reverify(root, ["--out", "out/report.json", "--day", day, "--rule", scheduled.id], flagged);
    assert.notEqual(exclusive.status, 0);
  });
});
