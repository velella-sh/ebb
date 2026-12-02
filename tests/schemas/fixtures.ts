import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import type { AnySchemaObject } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { lifecycleSchemaUrl } from "../../tools/static-api/schemas.js";

export const lifecycleSchemaDir = "schemas/lifecycle/1.0";

export async function readJson(path: string): Promise<AnySchemaObject> {
  return JSON.parse(await readFile(path, "utf8")) as AnySchemaObject;
}

export async function lifecycleValidators() {
  const ajv = new Ajv2020({ allErrors: true });
  const files = (await readdir(lifecycleSchemaDir)).filter((file) => file.endsWith(".schema.json")).sort();
  for (const file of files) {
    const schema = await readJson(lifecycleSchemaDir + "/" + file);
    assert.equal(schema.$id, lifecycleSchemaUrl + file);
    ajv.addSchema(schema);
  }
  return {
    files,
    get(name: string) {
      const validator = ajv.getSchema(lifecycleSchemaUrl + name + ".schema.json");
      assert.ok(validator, name);
      return validator;
    },
  };
}

export async function registryPaths(): Promise<string[]> {
  // These two JSON files are the source cache and action SHAs, not rule registries.
  const auxiliary = new Set(["github-actions-shas.json", "sources.lock.json"]);
  return (await readdir("registry"))
    .filter((name) => name.endsWith(".json") && !auxiliary.has(name))
    .sort()
    .map((name) => "registry/" + name);
}
