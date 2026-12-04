import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";

const root = resolve(process.argv[2] ?? ".");
const src = join(root, "src");
const groups: Record<"library" | "CLI" | "MCP", string[]> = { library: [], CLI: [], MCP: [] };
const plainThrowFiles = new Set<string>();
let plainThrows = 0;
let stderrSites = 0;
let mcpErrors = 0;

for (const name of readdirSync(src, { recursive: true, encoding: "utf8" })) {
  if (!/\.(?:[cm]?ts)$/.test(name) || name.endsWith(".d.ts")) continue;
  const path = join(src, name);
  const file = relative(root, path);
  const source = ts.createSourceFile(file, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  const surface =
    name === "cli.ts" || /^(cli|validate|conformance)\//.test(name)
      ? "CLI"
      : name.startsWith("mcp/")
        ? "MCP"
        : "library";

  const visit = (node: ts.Node) => {
    let kind: string | undefined;
    let expression: ts.Node = node;
    if (ts.isThrowStatement(node)) {
      kind = "throw";
      expression = node.expression;
      if (ts.isNewExpression(expression) && expression.expression.getText(source) === "Error") {
        plainThrows++;
        plainThrowFiles.add(file);
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(source);
      if (callee === "console.error" || /(?:^|\.)stderr\.write$/.test(callee)) {
        kind = "stderr";
        stderrSites++;
        expression = node.arguments[0] ?? node;
      } else if (callee === "process.exit") {
        kind = "exit";
        expression = node.arguments[0] ?? node;
      } else if (["writeCliError", "fail", "inputError", "toolError"].includes(callee)) {
        kind = callee;
      }
    } else if (ts.isBinaryExpression(node) && node.left.getText(source) === "process.exitCode") {
      kind = "exit";
      expression = node.right;
    } else if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(source) === "isError" &&
      node.initializer.kind === ts.SyntaxKind.TrueKeyword
    ) {
      kind = "isError";
      mcpErrors++;
      expression = node.parent;
    }
    if (kind) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      const body = expression.getText(source).replace(/\s+/g, " ");
      const errorClass = /\bnew (\w+)\(/.exec(body)?.[1] ?? "—";
      const code = /\b(?:new EbbError|inputError)\(\s*["']([a-z-]+)["']/.exec(body)?.[1] ?? "—";
      const fix = /(?:\bFix:|\bSuggested next step:|\bremedy:)/i.test(body);
      const docs = /https?:\/\/|docsLink\(/.test(body);
      const exit =
        kind === "exit"
          ? body
          : kind === "isError" || kind === "toolError"
            ? "isError"
            : kind === "stderr"
              ? (/\breturn ([012]);/.exec(node.parent.parent.getText(source))?.[1] ?? "—")
              : "—";
      const cells = [file, `${line}`, kind, errorClass, code, body, exit, fix ? "yes" : "—", docs ? "yes" : "—"];
      groups[surface].push(
        cells.map((value) => value.replace(/[&<>\\|`]/g, (character) => `&#${character.charCodeAt(0)};`)).join(" | "),
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

console.log(
  `${plainThrows} plain throws in ${plainThrowFiles.size} files, ${stderrSites} stderr sites, ${mcpErrors} literal MCP error sites.`,
);
console.log(
  "A dash marks details absent from the source expression or supplied elsewhere. Handler return codes can depend on the command.",
);
for (const [surface, rows] of Object.entries(groups)) {
  console.log(
    `\n## ${surface}\n\n| File | Line | Site | Class | Code | Source expression | Exit or result | Fix | Docs |\n| --- | ---: | --- | --- | --- | --- | --- | --- | --- |\n${rows.map((row) => `| ${row} |`).join("\n")}`,
  );
}
