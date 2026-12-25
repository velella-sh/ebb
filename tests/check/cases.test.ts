import assert from "node:assert/strict";
import { test } from "node:test";
import { asOf } from "../../src/as-of.js";
import { check, type CheckStatus } from "../../src/check.js";
import { LookupError, lookupProduct } from "../../src/lookup.js";
import { isSourceUsageRule, lifecycleEventPrecedence, type LifecycleEvent } from "../../src/registry.js";
import { rulesFor } from "../../src/rules-for.js";
import { versContains } from "../../src/vers.js";
import { readCases, registryRules } from "../../tools/rules/rule-cases.js";

/** Fixed calendar day so daysLeft stays clock-free in tests. */
const AS_OF = "2026-04-01";

/** lookup's longer event names and `supported` map onto check's short status. */
const checkStatusFromLookup: Record<LifecycleEvent | "supported", CheckStatus> = {
  supported: "ok",
  deprecated: "deprecated",
  "end-of-support": "unsupported",
  "end-of-life": "end-of-life",
  removed: "removed",
  "scheduled-end-of-life": "scheduled",
  "end-of-active-support": "scheduled",
  "end-of-extended-support": "scheduled",
};

function sortedIds(ids: readonly string[]): string[] {
  return [...ids].sort((left, right) => left.localeCompare(right));
}

function formatIds(ids: readonly string[]): string {
  return ids.length === 0 ? "none" : sortedIds(ids).join(", ");
}

/** Status the case's declared rules imply, independent of check / lookupProduct. */
function expectedStatusFromCaseRules(
  ruleIds: readonly string[],
  eventById: ReadonlyMap<string, LifecycleEvent>,
): CheckStatus {
  if (ruleIds.length === 0) return "ok";
  const events = ruleIds.map((id) => {
    const event = eventById.get(id);
    assert.ok(event !== undefined, `case names unknown rule id ${id}`);
    return event;
  });
  const primary = lifecycleEventPrecedence.find((event) => events.includes(event));
  assert.ok(primary !== undefined, `case rules have no known lifecycle event: ${formatIds(ruleIds)}`);
  return checkStatusFromLookup[primary];
}

test("behaviour cases match the component and source rule contracts", async () => {
  const files = await readCases(".");
  assert.ok(files.size > 0, "cases/ holds at least one file");

  const rules = await registryRules(".");
  const eventById = new Map(rules.map((rule) => [rule.id, rule.event]));
  const extendedSupportById = new Map(
    rules.filter((rule) => rule.event === "end-of-extended-support").map((rule) => [rule.id, rule.deadline]),
  );
  const differences: string[] = [];

  for (const [file, cases] of files) {
    for (const item of cases) {
      const label = `${file}: ${item.purl}@${item.version}`;
      const checked = check(item.purl, item.version, AS_OF);
      const checkIds = checked.matches.map((match) => match.ruleId);
      const expectedIds = item.rules;
      if (item.scope === "source") {
        const source = rulesFor(item.purl).filter(isSourceUsageRule);
        const applicable = source.filter((rule) => versContains(rule.vers, item.version)).map(({ id }) => id);
        // A package with only source rules is no product of its own, so lookup does not know it.
        const found = await lookupProduct(item.purl, item.version).then(
          ({ findings }) => findings,
          (error: unknown) => {
            if (error instanceof LookupError && /Unknown product/.test(error.message)) return [];
            throw error;
          },
        );
        const verdictIds = [...checkIds, ...found.map(({ ruleId }) => ruleId)];
        assert.deepEqual(sortedIds(applicable), sortedIds(expectedIds), label);
        assert.ok(
          source.every(({ id }) => !verdictIds.includes(id)),
          label,
        );
        continue;
      }
      const expectedLookupStatus = expectedStatusFromCaseRules(expectedIds, eventById);
      const extendedSupportUntil = expectedIds
        .map((id) => extendedSupportById.get(id))
        .find((date) => date !== undefined);
      let expectedStatus = expectedLookupStatus;
      if (extendedSupportUntil && AS_OF >= extendedSupportUntil) expectedStatus = "end-of-life";
      else if (extendedSupportUntil && expectedStatus === "end-of-life") expectedStatus = "unsupported";
      // A case with no rules is `no-data` when the component is unknown or older than its finished lines.
      if (expectedIds.length === 0 && (checked.coverage === "none" || checked.reason === "before-oldest-line")) {
        expectedStatus = "no-data";
      }

      if (sortedIds(checkIds).join("\n") !== sortedIds(expectedIds).join("\n")) {
        differences.push(`${label}: rules check=[${formatIds(checkIds)}] case=[${formatIds(expectedIds)}]`);
      }
      if (checked.status !== expectedStatus) {
        differences.push(
          `${label}: status check=${checked.status} case=${expectedStatus} (from rules [${formatIds(expectedIds)}])`,
        );
      }

      let lookup;
      try {
        lookup = await lookupProduct(item.purl, item.version);
      } catch (error) {
        // check returns no-data for packages with no registry entry; lookup cannot resolve them.
        if (error instanceof LookupError && /Unknown product/.test(error.message)) {
          if (checked.status !== "no-data" || checkIds.length !== 0) {
            differences.push(
              `${label}: lookup unknown product, but check returned status=${checked.status} rules=[${formatIds(checkIds)}]`,
            );
          }
          continue;
        }
        differences.push(`${label}: lookupProduct threw ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }

      const lookupStatus = checkStatusFromLookup[lookup.status];
      const lookupIds = lookup.findings.map((finding) => finding.ruleId);

      if (lookupStatus !== expectedLookupStatus) {
        differences.push(
          `${label}: status lookup=${lookup.status} (mapped ${lookupStatus}) case=${expectedLookupStatus}`,
        );
      }
      if (checked.extendedSupportUntil !== extendedSupportUntil) {
        differences.push(
          `${label}: extended support check=${checked.extendedSupportUntil} case=${extendedSupportUntil}`,
        );
      }
      if (sortedIds(checkIds).join("\n") !== sortedIds(lookupIds).join("\n")) {
        differences.push(`${label}: rules check=[${formatIds(checkIds)}] lookup=[${formatIds(lookupIds)}]`);
      }
    }
  }

  assert.deepEqual(differences, []);
});

test("PHP's transition to security-only maintenance does not end all support", async () => {
  const purl = "pkg:generic/php";
  const version = "8.4.1";
  const lookup = await lookupProduct(purl, version);
  assert.equal(lookup.status, "scheduled-end-of-life");
  assert.equal(lookup.deadline, "2028-12-31");
  assert.ok(
    lookup.findings.some((finding) => finding.event === "end-of-active-support" && finding.deadline === "2026-12-31"),
  );

  assert.equal(check("pkg:generic/php", "8.2.26").status, "scheduled");
  assert.equal(asOf("2027-01-01").check(purl, version).status, "scheduled");
  assert.equal(asOf("2029-01-01").check(purl, version).status, "end-of-life");
});
