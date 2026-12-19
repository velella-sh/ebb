import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { conventionViolations, packageDeclarations, readApiAudit } from "../../tools/contracts/api-audit.js";

function undocumentedExceptions(violations: readonly string[], exceptions: readonly string[]): string[] {
  return violations
    .filter((violation) => !exceptions.includes(violation))
    .map((violation) => `${violation}. See Conventions and Changes planned for 1.0 in docs/API-STABILITY.md.`);
}

test("all declaration exceptions have a named entry in the API stability page", () => {
  const doc = readFileSync("docs/API-STABILITY.md", "utf8");
  const section = doc.split("## Changes planned for 1.0\n")[1]?.split("\n## ")[0];
  assert.ok(section);
  const allowlisted = [...section.matchAll(/`([^\n`]+: [a-z ]+)`/gu)].map((match) => match[1]!).sort();
  const audit = readApiAudit(packageDeclarations(process.cwd()));
  const root = audit
    .filter(({ entryPoint, kind }) => entryPoint === "." && kind === "function")
    .map(({ name }) => name)
    .sort();
  const runtimeRow = doc.split("\n").find((line) => line.startsWith("| `@velella/ebb` |"));
  assert.ok(runtimeRow);
  const runtimeText = runtimeRow.split("Runtime: ")[1]?.split(". Public types")[0];
  assert.ok(runtimeText);
  assert.deepEqual([...runtimeText.matchAll(/`([^\n`]+)`/gu)].map((match) => match[1]).sort(), root);
  const violations = conventionViolations(audit);
  assert.deepEqual(undocumentedExceptions(violations, allowlisted), []);
  assert.deepEqual(allowlisted, violations, "Each allowlisted convention exception needs a current declaration.");
});

test("the conventions reject a new three-string function and an undefined lookup result", () => {
  const dir = mkdtempSync(join(tmpdir(), "ebb-api-convention-"));
  try {
    const file = join(dir, "index.d.ts");
    writeFileSync(
      file,
      `
export declare function three(purl: string, version: string, date: string): string;
export declare function missing(purl: string): string | undefined;
`,
    );
    const violations = conventionViolations(readApiAudit({ ".": file }));
    const unexpected = undocumentedExceptions(violations, []);
    assert.ok(unexpected.some((finding) => /three: positional arguments.*Conventions/u.test(finding)));
    assert.ok(unexpected.some((finding) => /missing: missing result.*Conventions/u.test(finding)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
