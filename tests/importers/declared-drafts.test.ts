import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { REGISTRY_V2_SCHEMA_VERSION, type RegistryV2Rule } from "../../src/registry.js";
import { declaredImporter } from "../../tools/importers/declared-drafts.js";
import { changedDeclarationEntries } from "../../tools/importers/declared-review.js";
import { diffDrafts } from "../../tools/importers/diff.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { runImporter } from "../../tools/importers/run.js";
import { DRAFT_REVIEWER } from "../../tools/importers/types.js";

const candidates = [{ ecosystem: "pypi", name: "Declared_Fixture", reason: "Synthetic fixture" }] as const;
const recording = await readRecording("tests/importers/recordings/declared-pypi.json");
const pinnedSource =
  "https://raw.githubusercontent.com/example-org/declared-fixture/1234567890abcdef1234567890abcdef12345678/lifecycle.json";

const run = (registryRules: readonly RegistryV2Rule[] = [], date?: string) =>
  runImporter(
    declaredImporter({ candidates, registryRules }),
    replayContext(recording, date ? new Date(date) : undefined),
  );

const registry = (rules: RegistryV2Rule[]) => ({
  schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
  ecosystem: "declared",
  rules,
});

test("the workflow promotes through the gates and merges without a manual review step", async () => {
  const workflow = (await readFile(".github/workflows/_importer.yml", "utf8")).split("\n  declared:")[1]!;
  const caller = await readFile(".github/workflows/declared-importer.yml", "utf8");
  assert.match(caller, /operation: declared/);
  assert.match(workflow, /node dist\/tools\/importers\/declared-run\.js drafts\.json/u);
  assert.match(workflow, /^\s*gh pr merge "\$open_pr" --auto --squash$/mu);
  assert.doesNotMatch(workflow, /--draft/u);
});

test("drafts the milestone and index entry from a commit-pinned source with pending upstream review", async () => {
  const { rules, notes, declarationEntries } = await run();
  assert.deepEqual(notes, []);
  assert.equal(rules.length, 1);
  const [draft] = rules;
  assert.ok(draft);
  assert.equal(draft.purl, "pkg:pypi/declared-fixture");
  assert.equal(draft.vers, "vers:pypi/>=2.0|<3.0");
  assert.equal(draft.event, "scheduled-end-of-life");
  assert.equal(draft.deadline, "2027-06-01");
  assert.equal(draft.severity, "low");
  assert.equal(draft.confidence, "confirmed");
  assert.equal(draft.sources[0]?.url, pinnedSource);
  assert.equal(draft.sources[0]?.accessedAt, "2026-12-03");
  assert.equal(draft.provenance.method, "upstream");
  assert.equal(draft.provenance.reviewer, DRAFT_REVIEWER);
  assert.deepEqual(declarationEntries, [
    {
      component: draft.purl,
      source: pinnedSource,
      form: "lifecycle.json",
      checkedAt: "2026-12-03",
      validation: "valid",
      nextEnd: draft.deadline,
    },
  ]);
});

test("an unchanged declaration keeps its reviewed rule ID on later observations and the boundary", async () => {
  const {
    rules: [first],
    declarationEntries,
  } = await run();
  assert.ok(first);
  const existing = { ...first, id: "declared.fixture.existing" };
  const rerun = await run([existing], "2026-12-04");
  const diff = diffDrafts(rerun, registry([existing]));
  assert.deepEqual(diff.unchanged, [existing.id]);
  assert.deepEqual(diff.added, []);
  assert.deepEqual(diff.removed, []);
  const entry = declarationEntries?.[0];
  assert.ok(entry);
  assert.deepEqual(changedDeclarationEntries(rerun.declarationEntries ?? [], [entry]), []);
  const repinned = { ...entry, source: entry.source.replace("1234567890", "abcdefabcd") };
  assert.deepEqual(changedDeclarationEntries([repinned], [entry]), [repinned]);

  const crossed = await run([existing], "2027-06-01");
  assert.equal(crossed.rules[0]?.id, existing.id);
  assert.equal(crossed.rules[0]?.event, "end-of-life");
});

test("overlapping vendor deadlines go to review and an adjacent range remains independent", async () => {
  const [first] = (await run()).rules;
  assert.ok(first);
  const vendor = {
    ...first,
    id: "pypi.fixture.vendor",
    ecosystem: "python",
    vers: "vers:pypi/>=2.5|<3.5",
    deadline: "2027-10-01",
    sources: [{ title: "Vendor support plan", url: "https://example.test/vendor", accessedAt: "2026-12-03" }],
    provenance: { ...first.provenance, importer: "pypi-status", method: "imported" as const },
  };
  const held = await run([vendor]);
  assert.deepEqual(held.rules, []);
  assert.equal(held.notes.length, 1);
  assert.match(held.notes[0]!, /pypi\.fixture\.vendor.*>=2\.5\|<3\.5.*disagreement on deadline/u);
  assert.ok(held.notes[0]?.includes(pinnedSource));
  assert.ok(held.notes[0]?.includes(vendor.sources[0]!.url));

  const reviewed = { ...first, id: "declared.fixture.existing" };
  const { unchanged, removed, changed } = diffDrafts(await run([vendor, reviewed]), registry([reviewed]));
  assert.deepEqual({ unchanged, removed, changed }, { unchanged: [reviewed.id], removed: [], changed: [] });

  const adjacent = await run([{ ...vendor, vers: "vers:pypi/>=3.0|<4.0" }]);
  assert.deepEqual(adjacent.rules, [first]);
  assert.deepEqual(adjacent.notes, []);
});

test("a vendor rule for the same range becomes one rule with the declaration as first source", async () => {
  const [first] = (await run()).rules;
  assert.ok(first);
  const vendor = {
    ...first,
    id: "pypi.fixture.vendor",
    ecosystem: "python",
    deadline: "2027-10-01",
    sources: [{ title: "Vendor support plan", url: "https://example.test/vendor", accessedAt: "2026-12-03" }],
    provenance: { ...first.provenance, importer: "pypi-status", method: "imported" as const },
  };
  const merged = await run([vendor]);
  assert.equal(merged.rules.length, 1);
  const [rule] = merged.rules;
  assert.equal(rule?.id, vendor.id);
  assert.equal(rule?.deadline, first.deadline);
  assert.deepEqual(
    rule?.sources.map(({ url }) => url),
    [pinnedSource, "https://example.test/vendor"],
  );
  assert.equal(rule?.sources[0]?.pointer, "/lines/0/endOfLife");
  assert.match(merged.notes[0] ?? "", /Merged .* into pypi\.fixture\.vendor.*disagreement on deadline/u);
});

test("the candidate list is built from selections and the index with no manual step", async () => {
  const { autoCandidates } = await import("../../tools/importers/declared-candidates.js");
  const list = autoCandidates({ npm: ["fresh-package"], pypi: ["Fresh_One"] }, ["pkg:npm/%40scope/indexed"], []);
  assert.deepEqual(
    list.map(({ ecosystem, name }) => `${ecosystem}:${name}`),
    ["npm:fresh-package", "pypi:Fresh_One", "npm:@scope/indexed"],
  );
  const names = ["a", "b", "c", "d", "e"];
  const window = (turn: number) =>
    autoCandidates({ npm: names, pypi: [] }, ["pkg:npm/indexed"], [], { size: 2, turn }).map(({ name }) => name);
  assert.deepEqual(window(0), ["a", "b", "indexed"]);
  assert.deepEqual(window(2), ["e", "a", "indexed"]);
  // Three consecutive runs reach every package in the selection.
  const reached = new Set([...window(0), ...window(1), ...window(2)]);
  assert.deepEqual([...reached].sort(), ["a", "b", "c", "d", "e", "indexed"]);
});
