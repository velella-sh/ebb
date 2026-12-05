import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import ts from "typescript";

function plainThrows(root: string): string[] {
  const sources = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) => /\.[cm]?ts$/.test(name));
  assert.ok(sources.length > 0, `No TypeScript sources in ${root}`);
  const violations: string[] = [];
  for (const name of sources) {
    if (name === "cjs-error.cts") continue;
    const source = ts.createSourceFile(name, readFileSync(join(root, name), "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (
        ts.isThrowStatement(node) &&
        ts.isNewExpression(node.expression) &&
        node.expression.expression.getText(source) === "Error"
      ) {
        violations.push(`${name}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return violations;
}

it("checks actual src TypeScript files for plain throws", () => {
  assert.deepEqual(plainThrows(resolve(process.cwd(), "src")), []);
});

it("detects plain throws and empty source paths", () => {
  const folder = mkdtempSync(join(tmpdir(), "ebb-plain-throw-"));
  try {
    assert.throws(() => plainThrows(folder), /No TypeScript sources/);
    writeFileSync(join(folder, "example.ts"), "throw new\n  Error('test');\nthrow new Error('test');");
    assert.deepEqual(plainThrows(folder), ["example.ts:1", "example.ts:3"]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
