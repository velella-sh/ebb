import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { packageTarball } from "../package-tarball.js";

const DEPRECATION_CODES = new Set([6385, 6387]);

const LEGACY_MAIN_EXPORTS: ReadonlyArray<readonly [subpath: string, symbol: string, isType?: boolean]> = [
  ["as-of", "applyAsOf"],
  ["bundled-rules", "bundledRules"],
  ["cache-paths", "defaultCacheDirectory"],
  ["check", "check"],
  ["countdown", "runCountdown"],
  ["data-bundle", "buildDataBundle"],
  ["data-release-log", "verifyReleaseLog"],
  ["data-signature", "verifyArtifactSignature"],
  ["data-source", "getActiveData"],
  ["data-status", "getDataStatus"],
  ["data-update", "updateData"],
  ["domain", "LifecycleScan", true],
  ["errors", "EbbError"],
  ["export/cle", "exportCle"],
  ["forecast", "buildForecast"],
  ["lookup", "lookupProduct"],
  ["min-support", "applyMinSupport"],
  ["package-files", "findPackageFile"],
  ["product-name", "rankProductsForName"],
  ["purl", "parsePurl"],
  ["registry", "validateRegistryV2"],
  ["required", "required"],
  ["result", "daysLeft"],
  ["rule-guards", "validateRegistry"],
  ["rule-lint", "lintRuleFiles"],
  ["rule-versions", "kubernetesRuleVersion"],
  ["vers", "versContains"],
  ["vers/gem", "gemScheme"],
  ["vers/index", "versContains"],
  ["vers/maven", "mavenScheme"],
  ["vers/nuget", "nugetScheme"],
  ["vers/pep440", "pep440Scheme"],
  ["vers/semver", "semverScheme"],
  ["version", "VERSION"],
];

function analyzeVirtualFile(
  source: string,
  consumerRoot = resolve("."),
): {
  semanticDiagnostics: readonly ts.Diagnostic[];
  deprecations: readonly ts.DiagnosticWithLocation[];
  service: ts.LanguageService;
  probeFile: string;
} {
  const probeFile = resolve(consumerRoot, "__deprecation_probe__.ts");
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    skipLibCheck: true,
  };

  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => options,
    getScriptFileNames: () => [probeFile],
    getScriptVersion: () => "1",
    getScriptSnapshot: (fileName) => {
      if (resolve(fileName) === probeFile) return ts.ScriptSnapshot.fromString(source);
      return existsSync(fileName) ? ts.ScriptSnapshot.fromString(readFileSync(fileName, "utf8")) : undefined;
    },
    getCurrentDirectory: () => consumerRoot,
    getDefaultLibFileName: (compilerOptions) => ts.getDefaultLibFilePath(compilerOptions),
    fileExists: (fileName) => resolve(fileName) === probeFile || ts.sys.fileExists(fileName),
    readFile: (fileName) => (resolve(fileName) === probeFile ? source : ts.sys.readFile(fileName)),
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };

  const service = ts.createLanguageService(host, ts.createDocumentRegistry());
  return {
    semanticDiagnostics: service.getSemanticDiagnostics(probeFile),
    deprecations: service
      .getSuggestionDiagnostics(probeFile)
      .filter((diagnostic) => DEPRECATION_CODES.has(diagnostic.code)),
    service,
    probeFile,
  };
}

test("current root @velella/ebb forms do not trigger deprecation diagnostics", () => {
  const { semanticDiagnostics, deprecations } = analyzeVirtualFile(`
import {
  type CheckAllEntry,
  type CheckAllError,
  type CheckAllErrorCode,
  type CheckAllItem,
  type CheckAllResult,
  type CheckAllSummary,
  type CheckEvent,
  type CheckMatch,
  type CheckResult,
  type CheckStatus,
  type EbbErrorCode,
  type EvidenceSource,
  type Rule,
  type RuleEvent,
  type RulesForOptions,
  check,
  checkAll,
  replacementFor,
  rulesFor,
} from "@velella/ebb";

const a: CheckResult = check("node", "18");
const b: CheckAllItem = { purl: "pkg:npm/request", version: "2.88.2" };
const c: CheckAllResult = checkAll([b]);
const d: RulesForOptions = { event: "deprecated" };
const e: Rule[] = rulesFor("pkg:npm/request", d);
const f = replacementFor("pkg:npm/node-sass", "9.0.0");
type UsedTypes =
  | CheckAllEntry
  | CheckAllError
  | CheckAllErrorCode
  | CheckAllSummary
  | CheckEvent
  | CheckMatch
  | CheckStatus
  | EbbErrorCode
  | EvidenceSource
  | RuleEvent;
export type { UsedTypes };
export { a, c, e, f };
`);
  assert.deepEqual(semanticDiagnostics, []);
  assert.deepEqual(deprecations, []);
});

test("every 0.1.0 subpath's main export shows as @deprecated in TypeScript editors", () => {
  const bindings: string[] = [];
  const lines: string[] = [];
  LEGACY_MAIN_EXPORTS.forEach(([subpath, symbol, isType], index) => {
    const alias = `legacy_${index}`;
    bindings.push(subpath);
    if (isType) {
      lines.push(`import type { ${symbol} as ${alias} } from "@velella/ebb/${subpath}";`);
      lines.push(`export type Use_${index} = ${alias};`);
    } else {
      lines.push(`import { ${symbol} as ${alias} } from "@velella/ebb/${subpath}";`);
      lines.push(`export const use_${index} = ${alias};`);
    }
  });

  const { semanticDiagnostics, deprecations, service, probeFile } = analyzeVirtualFile(lines.join("\n"));
  assert.deepEqual(semanticDiagnostics, []);
  const sourceFile = ts.createSourceFile("__deprecation_probe__.ts", lines.join("\n"), ts.ScriptTarget.ES2022, true);
  const flaggedLines = new Set(
    deprecations.map((diagnostic) => sourceFile.getLineAndCharacterOfPosition(diagnostic.start).line),
  );

  const missing = bindings.filter((_, index) => !flaggedLines.has(index * 2 + 1) && !flaggedLines.has(index * 2));
  assert.deepEqual(missing, [], `Expected @deprecated diagnostics for legacy subpaths: ${missing.join(", ")}`);
  for (const diagnostic of deprecations) {
    const quickInfo = service.getQuickInfoAtPosition(probeFile, diagnostic.start);
    const deprecatedTag = quickInfo?.tags?.find((tag) => tag.name === "deprecated");
    const tagText = ts.displayPartsToString(deprecatedTag?.text);
    assert.match(tagText, /@velella\/ebb/);
  }
});

const deprecatedTypes = {
  Result: "CheckResult",
  ResultMatch: "CheckMatch",
  ResultEvent: "CheckEvent",
  ResultStatus: "CheckStatus",
} as const;

const oldForms = [
  ["check(purlOrName, version, asOf)", "check(purlOrName, version, { asOf })"],
  ["EbbInstance.check(purlOrName, version, asOf)", "EbbInstance.check(purlOrName, version, { asOf })"],
  ...Object.entries(deprecatedTypes),
];

function consumerExample(current: boolean): string {
  const types = Object.entries(deprecatedTypes).map(([old, modern]) => (current ? modern : old));
  const [result, match, event, status] = types;
  const day = current ? "{ asOf }" : "asOf";
  const batch = current
    ? "checkAll(items, { asOf }).results"
    : "items.map(({ purl, version }) => check(purl, version, asOf))";
  return `
import { check, checkAll, createEbb, type ${types.join(", type ")} } from "@velella/ebb";
const purl = "pkg:github/nodejs/node";
const version = "22.0.0";
const items = [{ purl, version }, { purl: "pkg:npm/request", version: "2.88.2" }];
const asOf = "2026-04-01";
const instance = createEbb({ ecosystems: ["nodejs"] });
const root: ${result} = check(purl, version, ${day});
const scoped: ${result} = instance.check(purl, version, ${day});
const first: ${match} | undefined = root.matches[0];
const event: ${event} | undefined = first?.event;
const status: ${status} = root.status;
console.log(JSON.stringify({ root, scoped, event, status, results: ${batch}, clockFree: checkAll(items) }));
`;
}

test("the packed package suggests only the documented deprecations and runs both forms identically", () => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-api-consumer-"));
  const app = join(temp, "app");
  try {
    mkdirSync(app);
    writeFileSync(join(app, "package.json"), '{"type":"module","private":true}\n');
    const tarball = packageTarball(resolve("."), temp);
    execFileSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
      { cwd: app },
    );

    const oldSource = consumerExample(false);
    const currentSource = consumerExample(true);
    const old = analyzeVirtualFile(oldSource, app);
    const current = analyzeVirtualFile(currentSource, app);
    assert.deepEqual(old.semanticDiagnostics, []);
    assert.deepEqual(current.semanticDiagnostics, []);
    assert.deepEqual(current.deprecations, []);

    const checker = old.service.getProgram()!.getTypeChecker();
    const file = old.service.getProgram()!.getSourceFile(old.probeFile)!;
    const deprecatedCalls = new Set<string>();
    const deprecatedSymbols = new Set<string>();
    function visit(node: ts.Node): void {
      if (ts.isCallExpression(node)) {
        const tag = checker
          .getResolvedSignature(node)
          ?.getJsDocTags()
          .find(({ name }) => name === "deprecated");
        if (tag) {
          const callee = node.expression.getText(file);
          assert.match(ts.displayPartsToString(tag.text), /check\(purlOrName, version, \{ asOf \}\)/u);
          deprecatedCalls.add(callee);
        }
      } else if (ts.isImportSpecifier(node) && deprecatedTypes[node.name.text as keyof typeof deprecatedTypes]) {
        const exported = checker.getSymbolAtLocation(node.name);
        assert.ok(exported);
        const symbol = checker.getAliasedSymbol(exported);
        const replacement = deprecatedTypes[node.name.text as keyof typeof deprecatedTypes];
        const tag = symbol.getJsDocTags(checker).find(({ name }) => name === "deprecated");
        assert.ok(ts.displayPartsToString(tag?.text).includes(replacement));
        deprecatedSymbols.add(node.name.text);
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    assert.deepEqual([...deprecatedCalls].sort(), ["check", "instance.check"]);
    assert.deepEqual([...deprecatedSymbols].sort(), Object.keys(deprecatedTypes).sort());
    const suggested = new Set(
      old.deprecations.map(({ start, length }) => oldSource.slice(start, start + length).replace(/^type /u, "")),
    );
    assert.deepEqual([...suggested].sort(), [...Object.keys(deprecatedTypes), "check"].sort());

    const docs = readFileSync("docs/API-STABILITY.md", "utf8");
    const table = docs.split("## Deprecated in 0.2.2\n")[1]?.split("\n## ")[0];
    assert.ok(table);
    const rows = [...table.matchAll(/^\| `([^\n`]+)` \| `([^\n`]+)` \| 1\.0 \|$/gmu)].map(
      ([, oldForm, replacement]) => [oldForm, replacement],
    );
    assert.deepEqual(rows, oldForms);

    writeFileSync(join(app, "old.ts"), oldSource);
    writeFileSync(join(app, "current.ts"), currentSource);
    execFileSync(
      process.execPath,
      [
        resolve("node_modules/typescript/bin/tsc"),
        "--target",
        "es2022",
        "--module",
        "nodenext",
        "--strict",
        "--skipLibCheck",
        "old.ts",
        "current.ts",
      ],
      { cwd: app },
    );
    const output = (file: string): string => execFileSync(process.execPath, [file], { cwd: app, encoding: "utf8" });
    assert.equal(output("old.js"), output("current.js"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
