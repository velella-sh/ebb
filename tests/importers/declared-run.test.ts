import assert from "node:assert/strict";
import { cp, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { planWithdrawals, type DeclaredIndexEntry } from "../../tools/importers/declared-index.js";
import { runDeclared } from "../../tools/importers/declared-run.js";
import { declaredImporter } from "../../tools/importers/declared-drafts.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { runImporter } from "../../tools/importers/run.js";
import { mkdtemp } from "node:fs/promises";
import { verifiedRetirements } from "../../tools/sources/refresh-retirement.js";
import { registryRules } from "../../tools/rules/rule-cases.js";

const commit = "1234567890abcdef1234567890abcdef12345678";
const entry = (component: string, extra: Partial<DeclaredIndexEntry> = {}): DeclaredIndexEntry => ({
  component,
  source: `https://raw.githubusercontent.com/o/r/${commit}/lifecycle.json`,
  form: "lifecycle.json",
  checkedAt: "2026-12-01",
  validation: "valid",
  nextEnd: null,
  ...extra,
});

test("a dropped declaration retires on the second run, never on a fetch error", () => {
  const dropped = entry("pkg:npm/dropped");
  const first = planWithdrawals([dropped], [], [{ component: dropped.component, commit }], "2026-12-08");
  assert.deepEqual(first.withdrawals, []);
  assert.deepEqual(first.entries[0]?.absent, { day: "2026-12-08", commit });

  // The run could not read the project: nothing changes, nothing retires.
  const errored = planWithdrawals(first.entries, [], [], "2026-12-15");
  assert.deepEqual(errored.withdrawals, []);
  assert.deepEqual(errored.entries, first.entries);

  const second = planWithdrawals(first.entries, [], [{ component: dropped.component, commit }], "2026-12-15");
  assert.equal(second.withdrawals[0]?.component, dropped.component);
  assert.deepEqual(second.entries, []);

  // The declaration returning clears the first observation.
  const back = planWithdrawals(first.entries, [dropped], [], "2026-12-15");
  assert.equal(back.entries[0]?.absent, undefined);
});

test("a declared fixture package reaches the registry through the gates with no manual step", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-declared-run-"));
  for (const name of ["registry", "cases", "schemas", "metrics"]) await cp(name, join(root, name), { recursive: true });
  await mkdir(join(root, "tools/rule-checks"), { recursive: true });
  await cp("tools/rule-checks/evidence.json", join(root, "tools/rule-checks/evidence.json"));
  // Link each stored capture so the run can read them while anything new it saves stays in the temporary root.
  await mkdir(join(root, "tools/rule-checks/captures"));
  for (const name of await readdir("tools/rule-checks/captures")) {
    await symlink(
      join(process.cwd(), "tools/rule-checks/captures", name),
      join(root, "tools/rule-checks/captures", name),
    );
  }
  await cp("DATA-CHANGELOG.md", join(root, "DATA-CHANGELOG.md"));
  await writeFile(
    join(root, "registry/declared.json"),
    JSON.stringify({ schemaVersion: "ebb.declared.v1", entries: [] }),
  );
  const weeklyPath = join(root, "metrics/declared/weekly.json");
  const laterWeek = { week: "2026-12-14", projects: 0 };
  await mkdir(join(root, "metrics/declared"), { recursive: true });
  await writeFile(weeklyPath, JSON.stringify({ schemaVersion: "ebb.declared-weekly.v1", weeks: [laterWeek] }));

  const recording = await readRecording("tests/importers/recordings/declared-pypi.json");
  const candidates = [{ ecosystem: "pypi", name: "Declared_Fixture", reason: "Synthetic fixture" }] as const;
  const drafts = await runImporter(
    declaredImporter({ candidates, registryRules: [] }),
    replayContext(recording, new Date("2026-12-08")),
  );
  const source = `https://raw.githubusercontent.com/example-org/declared-fixture/${commit}/lifecycle.json`;
  const text = recording.responses.find(({ url }) => url === source)?.body ?? "";

  const result = await runDeclared({
    root,
    drafts,
    today: "2026-12-08",
    fetchText: async (url) => {
      assert.equal(url, source);
      return text;
    },
  });
  assert.deepEqual(result.failed, {});
  assert.equal(result.promoted.length, 1);
  const python = JSON.parse(await readFile(join(root, "registry/python.json"), "utf8"));
  const rule = python.rules.find(({ id }: { id: string }) => id === result.promoted[0]);
  assert.equal(rule.purl, "pkg:pypi/declared-fixture");
  assert.equal(rule.sources[0].url, source);
  assert.equal(rule.provenance.importer, "declared");
  assert.ok(rule.provenance.checks.every(({ result }: { result: string }) => result === "pass"));
  const cases = JSON.parse(await readFile(join(root, "cases/python.json"), "utf8"));
  assert.equal(cases.cases.filter(({ purl }: { purl: string }) => purl === rule.purl).length, 2);
  const weekly = JSON.parse(await readFile(weeklyPath, "utf8"));
  assert.deepEqual(weekly.weeks, [{ week: "2026-12-07", projects: 1 }, laterWeek]);

  // The project drops its declaration: the first absence changes nothing, the second retires the rule.
  const registryBefore = (await registryRules(root)).filter(({ id }) => id === rule.id);
  const absent = {
    ...drafts,
    rules: [],
    declarationEntries: [],
    declarationsAbsent: [{ component: rule.purl, commit }],
  };
  const none = async () => {
    throw new Error("No source is read for an absent declaration.");
  };
  const first = await runDeclared({ root, drafts: absent, today: "2026-12-09", fetchText: none });
  assert.deepEqual(first.withdrawn, []);
  const second = await runDeclared({ root, drafts: absent, today: "2026-12-16", fetchText: none });
  assert.deepEqual(second.withdrawn, [rule.id]);
  const after = await registryRules(root);
  assert.equal(
    after.some(({ id }) => id === rule.id),
    false,
  );
  const everything = [...(await registryRules(root)), ...registryBefore];
  assert.deepEqual([...(await verifiedRetirements(root, everything, await registryRules(root)))], [rule.id]);
  assert.match(
    await readFile(join(root, "DATA-CHANGELOG.md"), "utf8"),
    new RegExp(`Removed\\*\\* \\[.${rule.id}.\\]\\(`, "u"),
  );
});
