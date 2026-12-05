import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { REGISTRY_V2_SCHEMA_VERSION, type RegistryV2 } from "../../src/registry.js";
import { lintRuleFiles } from "../../src/rule-lint.js";
import { hasArchiveReference } from "../../tools/archive-reference.js";
import { measurePypiInactive, selectionForPypiObservations } from "../../tools/coverage/pypi-inactive.js";
import type { PypiObservations } from "../../tools/importers/pypi-audit.js";
import { type DraftRegistry, PENDING_REVIEWER } from "../../tools/importers/types.js";

test("the PyPI review batch covers each recorded gap and lints as pending drafts", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-pypi-review-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
  const [inactive, status, registry, capture, coverage, schema] = await Promise.all([
    readJson("importer-drafts/pypi-inactive-review-sample.json") as Promise<DraftRegistry>,
    readJson("importer-drafts/pypi-status-review-sample.json") as Promise<DraftRegistry>,
    readJson("registry/python.json") as Promise<RegistryV2>,
    readJson("metrics/coverage/pypi-inactive-observations.json") as Promise<PypiObservations>,
    readJson("metrics/coverage/pypi-inactive.json"),
    readJson("schemas/registry.v2.schema.json"),
  ]);
  assert.ok(capture.selection);
  const selection = await selectionForPypiObservations(capture);
  const measured = measurePypiInactive(selection, capture.date, capture.observations, registry);
  assert.deepEqual(measured, coverage);
  assert.equal(measured.checked, 5000);
  assert.equal(measured.selected, 5000);
  assert.equal(measured.complete, false);
  const reviewed = registry.rules.filter(({ provenance }) => provenance.reviewer === "codex-agent");
  const counts = {
    archived: 4 + reviewed.filter(({ provenance }) => provenance.importer === "pypi-status").length,
    inactive:
      1 +
      reviewed.filter(
        ({ provenance, confidence }) => provenance.importer === "pypi-inactive" && confidence !== "tentative",
      ).length,
    notice: reviewed.filter(
      ({ provenance, confidence }) => provenance.importer === "pypi-inactive" && confidence === "tentative",
    ).length,
  };
  assert.deepEqual(measured.totals, {
    archived: { flagged: 25, covered: counts.archived },
    deprecated: { flagged: 0, covered: 0 },
    quarantined: { flagged: 0, covered: 0 },
    "inactive-classifier": { flagged: 25, covered: counts.inactive },
    "summary-notice": { flagged: 1, covered: counts.notice },
  });
  assert.equal(measured.missing.length + counts.archived + counts.inactive + counts.notice - 5, 46);
  assert.deepEqual(measured.failed, [
    {
      name: "aaaaaaaaa",
      reasons: [
        "GET https://pypi.org/pypi/aaaaaaaaa/json failed: HTTP 404",
        "GET https://pypi.org/simple/aaaaaaaaa/ failed: HTTP 404",
      ],
    },
  ]);

  const rules = [...inactive.rules, ...status.rules];
  const identities = rules.map(({ purl }) => purl);
  const uncovered = new Set(measured.missing.map(({ name }) => `pkg:pypi/${name}`));
  assert.deepEqual(new Set(identities), uncovered);
  assert.equal(new Set(identities).size, rules.length);
  for (const draft of [inactive, status]) {
    assert.ok(
      draft.rules.every(
        (rule) =>
          rule.provenance.reviewer === PENDING_REVIEWER &&
          rule.provenance.importer === draft.importer &&
          rule.deadline === undefined &&
          rule.sources.every(({ archiveUrl, archivedAt }) =>
            archiveUrl === undefined ? archivedAt === undefined : hasArchiveReference(archiveUrl, archivedAt),
          ),
      ),
    );
  }
  assert.equal(inactive.rules.find(({ purl }) => purl === "pkg:pypi/sqlglotrs")?.confidence, "tentative");
  assert.ok(
    inactive.rules
      .filter(({ purl }) => purl !== "pkg:pypi/sqlglotrs")
      .every(({ confidence, confidenceNote }) => confidence === "likely" && confidenceNote),
  );
  assert.equal(
    registry.rules.find(({ purl }) => purl === "pkg:pypi/hijri-converter")?.replacements?.[0]?.purl,
    "pkg:pypi/hijridate",
  );

  const document = { schemaVersion: REGISTRY_V2_SCHEMA_VERSION, ecosystem: "python", rules };
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  assert.ok(validate(document), JSON.stringify(validate.errors));
  const file = join(directory, "python.json");
  await writeFile(file, JSON.stringify(document));
  const result = await lintRuleFiles([file]);
  assert.deepEqual(result.issues, []);
});
