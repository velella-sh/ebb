import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";
import ts from "typescript";

// Deno trims declarations to the public API during publication. Attaching types to
// implementation-only JS can leave dangling references to those trimmed symbols.
// Follow declaration imports from the entry points, independently of runtime imports.
const { exports: entries } = JSON.parse(readFileSync("jsr.json", "utf8")) as { exports: Record<string, string> };
const seen = new Set<string>();

function collectDeclarations(file: string): void {
  if (seen.has(file)) return;
  const declaration = file.replace(/\.js$/, ".d.ts");
  if (!existsSync(declaration)) return;
  seen.add(file);

  for (const { fileName } of ts.preProcessFile(readFileSync(declaration, "utf8")).importedFiles) {
    if (fileName.startsWith(".") && fileName.endsWith(".js")) {
      collectDeclarations(join(dirname(file), fileName));
    }
  }
}

for (const entry of Object.values(entries)) collectDeclarations(normalize(entry));

// Incremental builds may retain annotations from a previous set of exports.
for (const path of readdirSync("dist/src", { recursive: true, encoding: "utf8" })) {
  if (!path.endsWith(".js")) continue;
  const file = join("dist/src", path);
  const content = readFileSync(file, "utf8");
  const directive = `/* @ts-self-types="./${basename(file, ".js")}.d.ts" */\n`;
  if (seen.has(file) && !content.startsWith(directive)) writeFileSync(file, directive + content);
  if (!seen.has(file) && content.startsWith(directive)) writeFileSync(file, content.slice(directive.length));
}
