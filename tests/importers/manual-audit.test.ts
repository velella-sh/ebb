import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { loadRegistries } from "../../tools/check-sources.js";
import { MANUAL_AUDIT } from "../../tools/importers/adopt.js";
import { manualRules, verifyManualAudit, type ManualAudit } from "../../tools/importers/manual-audit.js";

test("every manual rule is accounted for, with a reason and a committed target", async () => {
  const audit = JSON.parse(await readFile(MANUAL_AUDIT, "utf8")) as ManualAudit;
  const current = await manualRules(".");
  verifyManualAudit(audit, current);
  assert.ok(current.length < audit.target);
  const rules = (await loadRegistries("registry")).flatMap(({ registry }) => registry.rules);
  const lookup = new Map(rules.map((rule) => [rule.id, rule]));
  for (const { id, importer, registry, source, class: sourceClass, evidence } of audit.adopted) {
    assert.equal(lookup.get(id)?.provenance.method, "imported", id);
    assert.equal(lookup.get(id)?.provenance.importer, importer, id);
    assert.equal(registry, `registry/${lookup.get(id)?.ecosystem}.json`);
    assert.ok(
      lookup.get(id)?.sources.some(({ url }) => url === source),
      id,
    );
    assert.ok(Object.hasOwn(audit.baselineCounts, sourceClass) && evidence.trim(), id);
  }
  assert.throws(
    () =>
      verifyManualAudit(
        {
          ...audit,
          remaining: audit.remaining.map((row, i) => (i ? row : { ...row, evidence: "" })),
        },
        current,
      ),
    /classification or evidence/,
  );
});
