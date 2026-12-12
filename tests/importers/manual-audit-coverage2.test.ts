import assert from "node:assert/strict";
import { test } from "node:test";

import type { RegistryV2Rule } from "../../src/registry.js";
import {
  classifyManual,
  manualRules,
  verifyManualAudit,
  type ManualAudit,
} from "../../tools/importers/manual-audit.js";
import type { DraftRegistry } from "../../tools/importers/types.js";
import type { Locators } from "../../tools/vendor-drift/locator.js";

function rule(id: string, purl: string, url: string, over: Record<string, unknown> = {}): RegistryV2Rule {
  return {
    id,
    purl,
    ecosystem: "nodejs",
    vers: "vers:semver/<1.0.0",
    event: "end-of-life",
    deadline: "2026-01-01",
    sources: [{ title: "s", url }],
    provenance: { method: "manual" },
    ...over,
  } as unknown as RegistryV2Rule;
}

function draft(importer: string, rules: RegistryV2Rule[]): DraftRegistry {
  return { importer, ecosystem: "nodejs", observedAt: "2026-01-01", rules, notes: [] } as DraftRegistry;
}

const row = (id: string, cls: string, source = "https://a.example/x") => ({
  id,
  registry: "registry/nodejs.json",
  source,
  class: cls,
  evidence: "because",
});

function audit(over: Partial<ManualAudit> = {}): ManualAudit {
  return {
    at: "2026-01-01",
    target: 5,
    counts: { "existing-importer": 1, "machine-feed": 0, "vendor-locator": 0, "no-automatable-source": 0 },
    baselineCounts: { "existing-importer": 1, "machine-feed": 0, "vendor-locator": 0, "no-automatable-source": 0 },
    baseline: 1,
    adopted: [],
    remaining: [row("r1", "existing-importer")],
    ...over,
  } as ManualAudit;
}

const current = [rule("r1", "pkg:npm/a", "https://a.example/x")];

test("manualRules reads only manual-method rules from the real registry", async () => {
  const rules = await manualRules(".");
  assert.ok(rules.every(({ provenance }) => provenance.method === "manual"));
});

test("verifyManualAudit accepts a consistent audit and rejects every stale or inconsistent shape", () => {
  assert.doesNotThrow(() => verifyManualAudit(audit(), current));
  assert.throws(() => verifyManualAudit(audit({ baseline: 4 }), current), /inconsistent/);
  assert.throws(() => verifyManualAudit(audit({ target: 0 }), current), /inconsistent/);
  assert.throws(() => verifyManualAudit(audit({ target: 1.5 }), current), /inconsistent/);
  assert.throws(() => verifyManualAudit(audit(), []), /inconsistent/);
  assert.throws(
    () =>
      verifyManualAudit(audit({ remaining: [{ ...row("r1", "existing-importer"), evidence: " " }] as never }), current),
    /Missing manual-rule classification/,
  );
  assert.throws(
    () => verifyManualAudit(audit({ remaining: [row("r1", "bogus")] as never }), current),
    /Missing manual-rule classification/,
  );
  assert.throws(
    () =>
      verifyManualAudit(
        audit({ remaining: [row("r1", "existing-importer", "https://other.example/")] as never }),
        current,
      ),
    /Missing manual-rule classification/,
  );
  assert.throws(
    () =>
      verifyManualAudit(
        audit({
          baselineCounts: {
            "existing-importer": 3,
            "machine-feed": 0,
            "vendor-locator": 0,
            "no-automatable-source": 0,
          },
        }),
        current,
      ),
    /Baseline manual count for existing-importer is stale/,
  );
  assert.throws(
    () =>
      verifyManualAudit(
        audit({
          counts: { "existing-importer": 0, "machine-feed": 0, "vendor-locator": 0, "no-automatable-source": 0 },
        }),
        current,
      ),
    /Manual count for existing-importer is stale/,
  );
  const dup = { ...row("x", "machine-feed"), draftId: "d", importer: "i" };
  assert.throws(() => verifyManualAudit(audit({ baseline: 3, adopted: [dup, dup] as never }), current), /inconsistent/);
});

test("classifyManual picks the most specific class and explains why", () => {
  const manual = rule("m", "pkg:npm/a", "https://a.example/x");
  const same = rule("d", "pkg:npm/a", "https://a.example/x");
  assert.deepEqual(classifyManual(manual, [draft("npm-1", [same])], {}), {
    id: "m",
    registry: "registry/nodejs.json",
    source: "https://a.example/x",
    class: "existing-importer",
    evidence: "npm-1: The matching draft has not passed adoption review.",
  });
  assert.match(classifyManual(manual, [draft("npm-1", [same])], {}, "gate failed").evidence, /npm-1: gate failed/);

  const distro = rule("u", "pkg:generic/ubuntu", "https://a.example/x");
  const fed = classifyManual(distro, [draft("distro-ubuntu", [distro])], {});
  assert.equal(fed.class, "machine-feed");
  assert.match(fed.evidence, /^https:\/\/salsa\.debian\.org\/.*ubuntu\.csv: The official feed/);
  assert.match(classifyManual(distro, [], {}, "nope").evidence, /: nope$/);

  const locators = { "https://a.example/x": [{ targets: [{ ruleId: "m" }] }] } as unknown as Locators;
  const located = classifyManual(manual, [], locators);
  assert.equal(located.class, "vendor-locator");
  assert.match(located.evidence, /no verified release-enumerating importer/);
  assert.equal(classifyManual(manual, [], locators, "failed gates").evidence, "failed gates");

  const other = rule("o", "pkg:npm/a", "https://a.example/x", { vers: "vers:semver/<2.0.0" });
  const different = classifyManual(manual, [draft("npm-9", [other])], {});
  assert.equal(different.class, "no-automatable-source");
  assert.match(different.evidence, /^npm-9 gives a different event, date or range/);
  assert.match(classifyManual(manual, [], {}).evidence, /^No verified importer draft/);
});
