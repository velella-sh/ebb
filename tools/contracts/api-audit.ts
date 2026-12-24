import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const entryPoints = [
  ".",
  "./predict",
  "./compat",
  "./image-variants",
  "./verify",
  "./pick-version",
  "./create",
  "./diff",
  "./vers/pep440",
];
const identityNames = new Set(["purl", "purlOrName", "name", "ruleId", "identity", "component", "id"]);

export function packageDeclarations(root: string): Record<string, string> {
  const { exports } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
    exports: Record<string, { types: string }>;
  };
  // pick-version is an internal declaration behind the public supportedVersions export.
  return Object.fromEntries(
    entryPoints.map((entry) => [
      entry, // Audited by module, not by export path: grouped entry points re-export several modules.
      resolve(root, entry === "." ? exports["."]!.types : `./dist/src/${entry.slice(2)}.d.ts`),
    ]),
  );
}

function documentation(symbol: ts.Symbol, checker: ts.TypeChecker): boolean {
  return symbol.getDocumentationComment(checker).length > 0;
}

function missingResult(type: ts.Type, checker: ts.TypeChecker, throws: string | null): string | null {
  const alternatives = type.isUnion() ? type.types : [type];
  if (alternatives.some((item) => item.flags & ts.TypeFlags.Undefined)) return "undefined";
  if (alternatives.some((item) => item.flags & ts.TypeFlags.Null)) return "null";
  if (checker.isArrayType(type) || checker.isTupleType(type)) return "[]";
  return throws ? "throw" : null;
}

function signatureDetails(signature: ts.Signature, declaration: ts.Declaration, checker: ts.TypeChecker) {
  const parameters = signature.getParameters().map((symbol) => {
    const name = symbol.getName();
    const type = checker.getTypeOfSymbolAtLocation(symbol, symbol.valueDeclaration ?? declaration);
    const concrete = checker.getNonNullableType(type);
    const options = /^(?:options|opts)$/u.test(name) && Boolean(concrete.flags & ts.TypeFlags.Object);
    return { name, type: checker.typeToString(type), options, hasAsOf: Boolean(concrete.getProperty("asOf")) };
  });
  const result = signature.getReturnType();
  const returns = checker.typeToString(result);
  const tags = signature.getJsDocTags();
  const throws =
    tags
      .filter(({ name }) => name === "throws" || name === "exception")
      .map(({ text }) => ts.displayPartsToString(text))
      .join("; ") || null;
  const identity = parameters.find(({ name }) => identityNames.has(name)) ?? null;
  const referenceDay = parameters.find(
    ({ name, options, hasAsOf }) => name === "asOf" || name === "date" || (options && hasAsOf),
  );
  return {
    parameters: parameters.map(({ name, type }) => ({ name, type })),
    positionalCount: parameters.filter(({ options }) => !options).length,
    identity: identity && { name: identity.name, type: identity.type },
    referenceDay: referenceDay ? (referenceDay.options ? "options.asOf" : referenceDay.name) : null,
    options: parameters.some(({ options }) => options),
    returns,
    missing: missingResult(result, checker, throws),
    throws,
    async: result.getSymbol()?.getName() === "Promise",
    network: /\b(fetch(?:es|ing)?|network|remote)\b/iu.test(
      ts.displayPartsToString(signature.getDocumentationComment(checker)),
    ),
    deprecated: tags.some(({ name }) => name === "deprecated"),
  };
}

export function readApiAudit(declarations: Record<string, string>) {
  const program = ts.createProgram(Object.values(declarations), {
    module: ts.ModuleKind.NodeNext,
    strict: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  return Object.entries(declarations).flatMap(([entryPoint, file]) => {
    const source = program.getSourceFile(file);
    const entrySymbol = source && checker.getSymbolAtLocation(source);
    if (!entrySymbol) throw new Error(`Missing declaration entry point ${entryPoint}: ${file}`);
    return checker
      .getExportsOfModule(entrySymbol)
      .map((exported) => {
        const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
        const declarations = symbol.getDeclarations() ?? [];
        const declaration = symbol.valueDeclaration ?? declarations[0];
        if (!declaration) throw new Error(`Missing declaration for ${entryPoint} ${exported.getName()}`);
        const name = exported.getName();
        const documented = documentation(symbol, checker);
        if (symbol.flags & ts.SymbolFlags.Value) {
          const signatures = checker.getTypeOfSymbolAtLocation(symbol, declaration).getCallSignatures();
          if (signatures.length > 0) {
            const suffix = name.endsWith("For") ? "For" : name.endsWith("Of") ? "Of" : null;
            return {
              kind: "function" as const,
              entryPoint,
              name,
              documented,
              suffix,
              signatures: signatures.map((signature) => signatureDetails(signature, declaration, checker)),
            };
          }
        }
        const alias =
          ts.isTypeAliasDeclaration(declaration) && ts.isTypeReferenceNode(declaration.type)
            ? declaration.type.typeName.getText()
            : symbol !== exported && symbol.getName() !== name
              ? symbol.getName()
              : null;
        const fields = declarations.flatMap((item) =>
          ts.isInterfaceDeclaration(item)
            ? item.members.map((member) => ({
                name: member.name?.getText() ?? member.getText(),
                documented: ts.getJSDocCommentsAndTags(member).length > 0,
              }))
            : [],
        );
        return {
          kind: symbol.flags & ts.SymbolFlags.Type ? ("type" as const) : ("value" as const),
          entryPoint,
          name,
          documented,
          alias,
          fields,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "en"));
  });
}

export type ApiAuditRow = ReturnType<typeof readApiAudit>[number];

export function conventionViolations(rows: readonly ApiAuditRow[]): string[] {
  return [
    ...new Set(
      rows.flatMap((row) => {
        if (row.kind !== "function") return [];
        const key = `${row.entryPoint} ${row.name}`;
        return row.signatures.flatMap((signature) => {
          const issues: string[] = [];
          const identity = signature.identity?.name;
          if (
            identity &&
            identity !== "purl" &&
            !(identity === "purlOrName" && ["check", "checkRange", "supportedVersions"].includes(row.name))
          )
            issues.push(`${key}: identity name`);
          if (signature.positionalCount > 2) issues.push(`${key}: positional arguments`);
          if (signature.referenceDay && signature.referenceDay !== "options.asOf") issues.push(`${key}: reference day`);
          if (signature.missing === "undefined") issues.push(`${key}: missing result`);
          if (signature.async && !signature.network) issues.push(`${key}: asynchronous local lookup`);
          if (
            row.suffix === "For" &&
            identity === "purl" &&
            !signature.parameters.some(({ name }) => name === "version")
          ) {
            issues.push(`${key}: lookup suffix`);
          }
          return issues;
        });
      }),
    ),
  ].sort();
}

export function formatApiAudit(rows: readonly ApiAuditRow[]): string {
  const code = (text: string | null): string =>
    text === null ? "—" : `\`${text.replaceAll("|", "&#124;").replaceAll("\n", " ")}\``;
  const functions = rows.flatMap((row) =>
    row.kind === "function"
      ? row.signatures.map((s) =>
          [
            row.entryPoint,
            row.name,
            String(s.positionalCount),
            s.identity ? code(`${s.identity.name}: ${s.identity.type}`) : "—",
            code(s.referenceDay),
            s.options ? "yes" : "no",
            code(s.returns),
            code(s.missing),
            code(s.throws),
            row.suffix ?? "—",
            s.async ? "yes" : "no",
            s.deprecated ? "yes" : "no",
          ].join(" | "),
        )
      : [],
  );
  const types = rows.flatMap((row) =>
    row.kind === "type"
      ? [
          [
            row.entryPoint,
            row.name,
            row.documented ? "yes" : "no",
            code(row.alias),
            row.fields
              .filter(({ documented }) => !documented)
              .map(({ name }) => name)
              .join(", ") || "—",
          ].join(" | "),
        ]
      : [],
  );
  return [
    "| Entry point | Function | Positional | Identity | Reference day | Options | Return | Missing | Documented errors | Suffix | Async | Deprecated |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...functions.map((line) => `| ${line} |`),
    "",
    "| Entry point | Type | Documented | Alias of | Undocumented fields |",
    "| --- | --- | --- | --- | --- |",
    ...types.map((line) => `| ${line} |`),
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const rows = readApiAudit(packageDeclarations(process.cwd()));
  process.stdout.write(process.argv.includes("--json") ? `${JSON.stringify(rows, null, 2)}\n` : formatApiAudit(rows));
}
