import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import { adoptRule, alignAdoptedDrafts } from "../../tools/importers/adopt.js";

test("adoption requires the same claim and later drafts preserve its stable ID and editorial guidance", () => {
  const existing: RegistryV2Rule = {
    id: "nodejs.runtime.existing",
    ecosystem: "nodejs",
    purl: "pkg:generic/nodejs",
    vers: "vers:semver/>=22.0.0|<23.0.0",
    event: "scheduled-end-of-life",
    deadline: "2027-04-30",
    title: "Existing title",
    summary: "Existing summary",
    severity: "low",
    sources: [{ title: "Schedule", url: "https://nodejs.org/", accessedAt: "2026-12-09" }],
    provenance: {
      method: "manual",
      observedAt: "2026-12-09",
      reviewedAt: "2026-12-09",
      reviewer: "editor",
      reviewers: ["editor"],
    },
    replacement: "Existing replacement",
    usage: [{ kind: "import", language: "javascript", module: "existing" }],
  };
  const importer = "nodejs-schedule";
  const draft: RegistryV2Rule = {
    ...existing,
    id: "nodejs.runtime.eol-22",
    title: "Draft title",
    replacement: "Draft replacement",
    provenance: { ...existing.provenance, method: "imported", importer },
  };
  assert.equal(adoptRule(existing, { ...draft, deadline: "2027-04-29" }, importer), undefined);
  const adopted = adoptRule(existing, draft, importer);
  assert.deepEqual(adopted, { ...existing, provenance: { ...existing.provenance, method: "imported", importer } });
  assert.ok(adopted);
  const ownership = [{ id: existing.id, draftId: draft.id, importer }];
  const batch = { importer, ecosystem: "nodejs", rules: [draft], notes: [], observedAt: "2026-12-09" };
  assert.deepEqual(alignAdoptedDrafts(batch, [adopted], ownership).rules, [adopted]);
  const amended = alignAdoptedDrafts({ ...batch, rules: [{ ...draft, deadline: "2027-04-29" }] }, [adopted], ownership)
    .rules[0]!;
  assert.equal(amended.id, existing.id);
  assert.equal(amended.deadline, "2027-04-29");
  assert.equal(amended.replacement, existing.replacement);
  assert.deepEqual(amended.usage, existing.usage);
});
