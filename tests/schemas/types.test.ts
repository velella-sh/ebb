import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";

type Schema = {
  $ref?: string;
  $defs?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  type?: "boolean" | "object" | "array" | "string" | "number" | "integer";
  const?: string;
  enum?: string[];
  oneOf?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  patternProperties?: Record<string, Schema>;
  required?: string[];
};

function toType(schema: Schema, definitions: Record<string, Schema>): string {
  if (schema.$ref !== undefined) {
    const target = definitions[schema.$ref.replace(/^#\/\$defs\//u, "")];
    assert.ok(target, `Unknown local reference ${schema.$ref}`);
    return toType(target, definitions);
  }
  if (schema.oneOf !== undefined) return schema.oneOf.map((item) => toType(item, definitions)).join(" | ");
  if (schema.enum !== undefined) return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  switch (schema.type) {
    case "boolean":
      return "boolean";
    case "string":
      return "string";
    case "integer":
    case "number":
      return "number";
    case "array":
      assert.ok(schema.items);
      return `(${toType(schema.items, definitions)})[]`;
    case "object": {
      if (typeof schema.additionalProperties === "object")
        return `Record<string, ${toType(schema.additionalProperties, definitions)}>`;
      if (schema.properties === undefined) return "Record<string, unknown>";
      const fields = Object.entries(schema.properties).map(([field, value]) => {
        const optional = schema.required?.includes(field) ? "" : "?";
        return `${JSON.stringify(field)}${optional}: ${toType(value, definitions)}`;
      });
      if (schema.patternProperties !== undefined) {
        const pattern = "^x-[a-z0-9]+(?:-[a-z0-9]+)*$";
        assert.deepEqual(Object.keys(schema.patternProperties), [pattern]);
        fields.push("[extension: `x-${string}`]: " + toType(schema.patternProperties[pattern]!, definitions));
      }
      return `{ ${fields.join("; ")} }`;
    }
    default:
      throw new Error(`Unsupported type projection: ${JSON.stringify(schema)}`);
  }
}

test("the 1.0 wire rule agrees with the exported RegistryV2Rule type", async () => {
  const schema = JSON.parse(await readFile("schemas/lifecycle/rule.schema.json", "utf8")) as Schema;
  const wireType = toType(schema, schema.$defs ?? {});
  const source = `
import type { RegistryV2Rule } from "./src/index.js";
type Wire = ${wireType};
type Evidence = Wire["sources"][number];
type Usage = NonNullable<Wire["usage"]>[number];
type ConfigKey = Extract<Usage, { kind: "config-key" }>;
type Call = Extract<Usage, { kind: "call" }>;
type V2CallApiView = Omit<Call, "language"> & {
  language: Call["language"] | "java" | "kotlin";
};
type ConfigKeyApiView = Omit<ConfigKey, "language"> & {
  language: ConfigKey["language"] | "rust" | "csharp" | "java" | "kotlin" | "ruby" | "php" | "swift" | "dart";
};

// The broader historical API type remains source-compatible. These differences
// are intentional; AJV covers the stricter wire requirements and conditions.
type WireApiView = Omit<Wire, "sources" | "sourceStatus" | "usage"> & {
  sources: (Omit<Evidence, "accessedAt"> & Partial<Pick<Evidence, "accessedAt">>)[];
  sourceStatus?: string;
  usage?: (Exclude<Usage, ConfigKey | Call> | ConfigKeyApiView | V2CallApiView)[];
};
type LegacyRename = Pick<RegistryV2Rule, "renamedFrom">;
type Public = Omit<RegistryV2Rule, keyof LegacyRename>;
type Assert<T extends true> = T;
type Assignable<T, U> = [T] extends [U] ? true : false;
type Shape<T> = T extends (infer Item)[] ? Shape<Item>[] : T extends object ? { [K in keyof T]: Shape<T[K]> } : T;
type Exact<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type WireToPublic = Assert<Assignable<WireApiView, Public>>;
type PublicToWire = Assert<Assignable<Public, WireApiView>>;
type AllFields = Assert<Exact<Shape<WireApiView>, Shape<Public>>>;
type RenameField = Assert<Exact<LegacyRename, { renamedFrom?: string }>>;
type StatusIsAString = Assert<Assignable<Pick<Wire, "sourceStatus">, Pick<RegistryV2Rule, "sourceStatus">>>;
`;
  const name = resolve("schema-type-test.ts");
  const options: ts.CompilerOptions = {
    strict: true,
    exactOptionalPropertyTypes: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    noEmit: true,
    skipLibCheck: true,
    types: ["node"],
  };
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (file, languageVersion, ...args) =>
    file === name ? ts.createSourceFile(file, source, languageVersion) : getSourceFile(file, languageVersion, ...args);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([name], options, host));
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, host));
});
