import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { formatApiAudit, packageDeclarations, readApiAudit } from "../../tools/contracts/api-audit.js";

test("the API inventory reads declaration signatures, TSDoc and aliases", () => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-api-audit-"));
  try {
    const file = join(temp, "index.d.ts");
    writeFileSync(
      file,
      `
/** A lifecycle rule. */
export interface Rule {
  /** Package URL of the component. */
  purl: string;
  undocumented: string;
}
/** @deprecated Use Rule. */
export type FormerRule = Rule;
/** Looks up a rule. @throws {PurlError} An invalid package URL. */
export declare function ruleFor(purl: string, version: string, options?: { asOf?: string }): Rule | null;
export declare function legacy(purlOrName: string, version: string, asOf?: string): Rule[];
`,
    );
    const rows = readApiAudit({ ".": file });
    const [alias, legacy, rule, lookup] = rows;
    assert.equal(alias?.kind, "type");
    assert.equal(alias.alias, "Rule");
    assert.equal(rule?.kind, "type");
    assert.equal(rule.documented, true);
    assert.deepEqual(rule.fields, [
      { name: "purl", documented: true },
      { name: "undocumented", documented: false },
    ]);
    assert.equal(lookup?.kind, "function");
    const signature = lookup.signatures[0]!;
    assert.equal(signature.positionalCount, 2);
    assert.deepEqual(signature.identity, { name: "purl", type: "string" });
    assert.equal(signature.referenceDay, "options.asOf");
    assert.equal(signature.options, true);
    assert.equal(signature.missing, "null");
    assert.match(signature.throws ?? "", /PurlError/);
    assert.equal(legacy?.kind, "function");
    assert.equal(legacy.signatures[0]?.referenceDay, "asOf");
    assert.equal(legacy.signatures[0]?.missing, "[]");
    assert.match(formatApiAudit(rows), /\| \. \| ruleFor \| 2 \|/u);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("the built audit reports the old and current reference-day forms on the root", () => {
  const rows = readApiAudit(packageDeclarations(process.cwd()));
  assert.deepEqual(
    [...new Set(rows.map(({ entryPoint }) => entryPoint))],
    [
      ".",
      "./predict",
      "./compat",
      "./image-variants",
      "./verify",
      "./pick-version",
      "./create",
      "./diff",
      "./vers/pep440",
    ],
  );
  const check = rows.find(({ entryPoint, name }) => entryPoint === "." && name === "check");
  assert.equal(check?.kind, "function");
  assert.deepEqual(
    check.signatures.map(({ referenceDay, deprecated }) => [referenceDay, deprecated]),
    [
      ["options.asOf", false],
      ["asOf", true],
      ["options.asOf", false],
    ],
  );
});
