import { readFileSync } from "node:fs";
import { toolWorkspace } from "../tool-workspace.js";
import { trackDeadline } from "../../tools/issue-to-rule/derived.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "../../tools/issue-to-rule/parse.js";
import { candidate, validation } from "../../tools/issue-to-rule/declared.js";
import { draft } from "../../tools/issue-to-rule/draft.js";
import { submission, feedback, resolution } from "../../tools/issue-to-rule/reply.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const body = Object.entries({
  "Rule ID": "database.postgresql.eol-35",
  "Registry ecosystem": "database",
  "Package URL (purl)": "pkg:generic/postgresql",
  "Affected range (VERS)": "vers:semver/>=35.0.0|<36.0.0",
  "Matching version": "35.0.1",
  "Outside version": "36.0.0",
  Event: "scheduled-end-of-life",
  Deadline: "2040-11-12",
  "Authoritative Evidence URL": "https://www.postgresql.org/support/versioning/",
  "Single source reason": "sole-publisher",
  Successor: "vendor-names-none",
  "Wayback timestamp": "20261215121005",
})
  .map(([k, v]) => "### " + k + "\n\n" + v)
  .join("\n\n");
const page = "<table><tr><th>Version</th><th>Final Release</th></tr><tr><td>35</td><td>2040-11-12</td></tr></table>";
const today = "2026-12-19";
const rules = [{ ecosystem: "database" } as RegistryV2Rule];
test("form ignores prose and rejects ambiguous, private or malformed values", () => {
  assert.deepEqual(parse(body + "\n### Notes\nremoved"), parse(body));
  assert.throws(() => parse(body + "\n### Event\nremoved"), /once/);
  assert.throws(() => parse(body.replace("www.postgresql.org", "127.0.0.1")), /HTTPS/);
  assert.throws(() => parse(body.replace("11-12", "02-31")), /Deadline/);
  assert.throws(() => parse(body.replace("### Event", "### Notes")), /Event/);
  assert.throws(() => parse(body.replace("35.0.1", "37.0.1")), /VERS/);
});
test("draft requires live vendor range, event and date before the archive", async () => {
  const form = parse(body);
  const result = await draft(form, rules, today, async () => page);
  assert.equal(result.rule.deadline, form.deadline);
  assert.equal(result.rule.noSuccessor?.source, form.url);
  assert.equal(result.rule.singleSource?.reason, "sole-publisher");
  assert.throws(() => parse(body.replace("vendor-names-none", "anything")), /Successor/);
  await assert.rejects(
    draft(form, rules, today, async () => "<p>Other</p>"),
    /claim-on-source/,
  );
  await assert.rejects(
    draft(form, rules, today, async () => page.replace("11-12", "11-11")),
    /date-on-source/,
  );
});
test("correction finds unique PURL, preserves ID and records the prior date", async () => {
  const form = parse(body, true);
  const { rule } = await draft({ ...form, correction: false }, rules, today, async () => page);
  rule.deadline = "2039-11-12";
  const result = await draft({ ...form, id: "" }, [rule], today, async () => page);
  assert.equal(result.rule.id, rule.id);
  assert.match(result.log!, /2039-11-12.*2040-11-12/);
  await assert.rejects(
    draft(form, [rule], today, async () => page.replace("2040", "2039")),
    /date-on-source/,
  );
});
test("declaration response requires validated ownership and full release pin", () => {
  const request = candidate(
    "### Package registry\nnpm\n### Package name\nabc\n### Public project repository\nhttps://github.com/acme/abc\n### Declaration path\nlifecycle.json",
  );
  assert.equal(request.project.name, "abc");
  const entry = {
    component: "pkg:npm/abc",
    validation: "valid",
    form: "lifecycle.json",
    source: "https://raw.githubusercontent.com/acme/abc/" + "a".repeat(40) + "/lifecycle.json",
    checkedAt: today,
    nextEnd: null,
  } as const;
  assert.match(validation(request, [entry]), /passed/);
  for (const source of [entry.source.replace("acme", "other"), entry.source.replace("a".repeat(40), "main")])
    assert.match(validation(request, [{ ...entry, source }]), /No valid/);
  assert.match(validation(request, [{ ...entry, validation: "invalid" }]), /No valid/);
});
test("edits invalidate drafts and carried submissions stay open", () => {
  const issue = {
    body,
    state: "open",
    number: 1,
    author_association: "NONE",
    user: { id: 42, type: "User" },
    labels: [{ name: "new-product" }],
  };
  assert.notEqual(submission(issue).branch, submission({ ...issue, body: body.replace("2040", "2041") }).branch);
  assert.equal(resolution("a.b", "abc", true), undefined);
  assert.match(resolution("a.b", "abc", false)!, /commit\/abc.*rules\/a.b/);
  assert.match(feedback(Error("secret")), /Edit the form/);
});

test("watched tables require one live date for the submitted version line", async () => {
  const form = parse(body);
  const { rule } = await draft(form, rules, today, async () => page);
  const locator = { kind: "html-table" as const, lineHeader: "Version", dateHeader: "Final Release", targets: [] };
  const tables = { [form.url]: [locator] };
  assert.throws(() => trackDeadline(tables, rule, form.match, page.replace("2040", "2041")), /unambiguous/);
  assert.equal(trackDeadline(tables, rule, form.match, page), true);
  assert.deepEqual(locator.targets, [{ ruleId: rule.id, line: "35" }]);
  assert.equal(trackDeadline(tables, rule, form.match, page), false);
});

test("declaration intake skips malformed forms and only replies to unchanged requests", (t) => {
  const { write, read, run, env } = toolWorkspace(t);
  env.GITHUB_REPOSITORY = "test/ebb";
  env.EBB_ISSUE_CANDIDATES = "candidates";
  const issue = {
    number: 1,
    state: "open",
    user: { type: "User" },
    labels: [{ name: "area:data" }],
    body: "### Package registry\nnpm\n### Package name\nabc\n### Public project repository\nhttps://github.com/acme/abc\n### Declaration path\nlifecycle.json",
  };
  write(
    "gh",
    `#!/bin/sh
case "$2" in
 */issues/1/comments) /bin/cat > reply; echo '{}' ;;
 */issues/1/comments?*) echo '[]' ;;
 */issues/1) printf '%s' '${JSON.stringify(issue)}' ;;
 */issues/2) printf '%s' '${JSON.stringify({ ...issue, number: 2, body: issue.body + " edited" })}' ;;
 */issues?state*) printf '%s' '${JSON.stringify([issue, { ...issue, number: 2 }, { ...issue, number: 3, body: "### Package registry" }])}' ;;
 *) exit 1 ;;
esac`,
  );
  const collect = run("issue-to-rule/declared", "collect");
  assert.equal(collect.status, 0, collect.stderr);
  assert.deepEqual(
    JSON.parse(read("candidates")).map((p: { name: string }) => p.name),
    ["abc", "abc"],
  );
  write("drafts.json", JSON.stringify({ importer: "declared", rules: [], notes: ["No declarations"] }));
  write("registry/declared.json", JSON.stringify({ schemaVersion: "ebb.declared.v1", entries: [] }));
  const schema = "schemas/declared.v1.schema.json";
  write(schema, readFileSync(schema, "utf8"));
  const promotion = run("importers/declared-run", "drafts.json", "summary");
  assert.equal(promotion.status, 0, promotion.stderr);
  assert.equal(read("summary"), promotion.stdout);
  assert.match(promotion.stdout, /Rules promoted: 0/);
  const reply = run("issue-to-rule/declared", "reply");
  assert.equal(reply.status, 0, reply.stderr);
  assert.match(JSON.parse(read("reply")).body, /No valid declaration/);
});

test("draft distinguishes an unreadable source from a missing archive", async () => {
  const form = parse(body);
  const unavailable = async () => {
    throw Error("offline");
  };
  await assert.rejects(draft(form, rules, today, unavailable), /public source URL/);
  await assert.rejects(
    draft(form, rules, today, async (url) => (url === form.url ? page : unavailable())),
    /Wayback timestamp/,
  );
});

test("preparing a correction updates cases, the audit trail and monitored release line together", async (t) => {
  const { cwd, read, write } = toolWorkspace(t);
  const { prepare } = await import("../../tools/issue-to-rule/draft.js");
  const { execFileSync } = await import("node:child_process");
  const form = parse(body, true);
  const { rule } = await draft(parse(body), rules, today, async () => page);
  rule.deadline = "2039-11-12";
  write(
    "registry/database.json",
    JSON.stringify({ schemaVersion: "ebb.registry.v2", ecosystem: "database", rules: [rule] }),
  );
  write("cases/database.json", JSON.stringify({ cases: [{ purl: rule.purl, version: "35.1.0", rules: [rule.id] }] }));
  write("DATA-CHANGELOG.md", "# Data\n\n---\n");
  write(
    "tools/vendor-drift/locators.json",
    JSON.stringify({
      [form.url]: [{ kind: "html-table", lineHeader: "Version", dateHeader: "Final Release", targets: [] }],
    }),
  );
  write("metrics/purl/.keep", "");
  write("tools/coverage/expected/.keep", "");
  write("registry/tables/.keep", "");
  for (const file of ["schemas/prediction.v1.schema.json", "metrics/purl/candidates.json"])
    write(file, readFileSync(file, "utf8"));
  execFileSync("git", ["init", "-q"], { cwd });
  execFileSync(
    "git",
    ["-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "-qm", "seed", "--allow-empty"],
    { cwd },
  );
  const root = process.cwd();
  process.chdir(cwd);
  try {
    const result = await prepare(form, today, async () => page);
    assert.equal(result.id, rule.id);
    assert.match(read("DATA-CHANGELOG.md"), /2039-11-12.*2040-11-12/);
    assert.equal(JSON.parse(read("registry/database.json")).rules[0].deadline, form.deadline);
    assert.equal(JSON.parse(read("cases/database.json")).cases.length, 3);
    assert.equal(JSON.parse(read("tools/vendor-drift/locators.json"))[form.url][0].targets[0].ruleId, rule.id);
  } finally {
    process.chdir(root);
  }
});

test("verification refuses edited issues and future submissions before preparing a draft", async (t) => {
  const { origin, verifyIssue } = await import("../../tools/issue-to-rule/verify.js");
  const { cwd, write } = toolWorkspace(t);
  const issue = {
    number: 19,
    state: "open",
    author_association: "NONE",
    body,
    user: { id: 42, type: "User" },
    labels: [{ name: "new-product" }],
  };
  const { branch } = submission(issue);
  write(
    "gh",
    `#!/bin/sh
printf '%s' '${JSON.stringify(issue)}'`,
  );
  write("git", "#!/bin/sh\necho 9999-12-31");
  const env = process.env;
  try {
    process.env = { PATH: cwd, GITHUB_REPOSITORY: "test/ebb" };
    assert.throws(() => origin("unknown"), /Invalid issue branch/);
    assert.throws(
      () => origin(submission({ ...issue, body: body.replace("2040", "2041") }).branch),
      /Issue has changed/,
    );
    const request = origin(branch);
    assert.equal(request.issue.number, 19);
    await assert.rejects(verifyIssue(request, "base", "head"), /Future submission/);
  } finally {
    process.env = env;
  }
});
