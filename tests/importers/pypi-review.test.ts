import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { REGISTRY_V2_SCHEMA_VERSION, type RegistryV2 } from "../../src/registry.js";
import { lintRuleFiles } from "../../src/rule-lint.js";
import { hasArchiveReference } from "../../tools/archive-reference.js";
import { measurePypiInactive } from "../../tools/coverage/pypi-inactive.js";
import type { PypiObservations } from "../../tools/importers/pypi-audit.js";
import { readPypiSelection } from "../../tools/importers/selection/pypi-top.js";
import { type DraftRegistry, PENDING_REVIEWER } from "../../tools/importers/types.js";

test("the PyPI review samples reproduce the scoped coverage and lint as pending drafts", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-pypi-review-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
  const [inactive, status, registry, capture, coverage, schema, selection] = await Promise.all([
    readJson("importer-drafts/pypi-inactive-review-sample.json") as Promise<DraftRegistry>,
    readJson("importer-drafts/pypi-status-review-sample.json") as Promise<DraftRegistry>,
    readJson("registry/python.json") as Promise<RegistryV2>,
    readJson("metrics/coverage/pypi-inactive-observations.json") as Promise<PypiObservations>,
    readJson("metrics/coverage/pypi-inactive.json"),
    readJson("schemas/registry.v2.schema.json"),
    readPypiSelection(),
  ]);
  assert.equal(capture.selectionSha256, selection.sha256);
  const measured = measurePypiInactive(selection, capture.date, capture.observations, registry);
  assert.deepEqual(measured, coverage);
  assert.equal(measured.checked, 5000);
  assert.equal(measured.selected, 5000);
  assert.equal(measured.complete, false);
  assert.deepEqual(measured.totals, {
    archived: { flagged: 25, covered: 4 },
    deprecated: { flagged: 0, covered: 0 },
    quarantined: { flagged: 0, covered: 0 },
    "inactive-classifier": { flagged: 25, covered: 1 },
    "summary-notice": { flagged: 1, covered: 0 },
  });
  assert.equal(measured.missing.length, 46);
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
  assert.equal(rules.length, 11);
  assert.equal(new Set(identities).size, rules.length);
  assert.ok(identities.every((identity) => uncovered.has(identity)));
  for (const draft of [inactive, status]) {
    assert.ok(
      draft.rules.every(
        (rule) =>
          rule.provenance.reviewer === PENDING_REVIEWER &&
          rule.provenance.importer === draft.importer &&
          rule.deadline === undefined &&
          rule.confidence === "likely" &&
          rule.confidenceNote,
      ),
    );
  }
  assert.ok(
    inactive.rules.every(({ sources }) => sources.every((s) => hasArchiveReference(s.archiveUrl, s.archivedAt))),
  );
  assert.ok(status.rules.every(({ sources }) => sources[1]?.archiveUrl === undefined));
  assert.equal(
    inactive.rules.find(({ purl }) => purl === "pkg:pypi/hijri-converter")?.replacements?.[0]?.purl,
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
