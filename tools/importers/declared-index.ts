import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { milestoneNames, type Declaration } from "../../src/validate/declaration.js";
import type { PinnedDeclarationSource } from "./declared.js";

export interface DeclaredIndexEntry {
  component: string;
  source: string;
  form: PinnedDeclarationSource["form"];
  checkedAt: string;
  validation: "valid" | "invalid";
  nextEnd: string | null;
}

export async function readDeclarationIndex(root: string, indexPath = join(root, "registry", "declared.json")) {
  const [schema, source] = await Promise.all([
    readFile(join(root, "schemas", "declared.v1.schema.json"), "utf8"),
    readFile(indexPath, "utf8"),
  ]);
  const index: unknown = JSON.parse(source);
  const validate = new Ajv2020().compile<{ entries: DeclaredIndexEntry[] }>(JSON.parse(schema));
  if (!validate(index)) throw new Error(`Invalid declarations index: ${JSON.stringify(validate.errors)}`);
  return index.entries;
}

export function declarationIndexEntry(
  declaration: Declaration,
  source: Pick<PinnedDeclarationSource, "url" | "form">,
  checkedAt: string,
): DeclaredIndexEntry {
  const ends = (declaration.lines ?? [])
    .flatMap((line) => milestoneNames.map((name) => line[name]))
    .flatMap((value) => (value === undefined ? [] : [typeof value === "string" ? value : value.date]));
  return {
    component: declaration.component,
    source: source.url,
    form: source.form,
    checkedAt,
    validation: "valid",
    nextEnd: ends.filter((day) => day >= checkedAt).sort()[0] ?? null,
  };
}
