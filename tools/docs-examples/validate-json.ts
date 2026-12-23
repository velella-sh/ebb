import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { Outcome } from "./consumer.js";
import type { Block } from "./inventory.js";

const knownVersions: Record<string, string> = {
  "ebb.api.v1": "static-api.v1.schema.json",
  "ebb.codenames.v1": "codenames.v1.schema.json",
  "ebb.evidence-resolution.v1": "evidence-resolution.v1.schema.json",
  "ebb.support-context.v1": "support-context.v1.schema.json",
  "ebb.lifecycle-consequences.v1": "lifecycle-consequences.v1.schema.json",
  "ebb.python-compatibility.v1": "python-compatibility.v1.schema.json",
  "ebb.release-metadata.v1": "release-metadata.v1.schema.json",
  "ebb.compat.v1": "compat.v1.schema.json",
  "ebb.javascript-compatibility.v1": "javascript-compatibility.v1.schema.json",
  "ebb.database-driver-compatibility.v1": "database-driver-compatibility.v1.schema.json",
  "ebb.kubernetes-compatibility.v1": "kubernetes-compatibility.v1.schema.json",
  "ebb.gpu-compatibility.v1": "gpu-compatibility.v1.schema.json",
  "ebb.support-optimizer.v1": "support-optimizer.v1.schema.json",
  "ebb.upgrade-paths.v1": "upgrade-paths.v1.schema.json",
  "ebb.decision-diff.v1": "decision-diff.v1.schema.json",
  "ebb.data-bundle.v2": "data-bundle.v2.schema.json",
  "ebb.image-variants.v1": "image-variants.v1.schema.json",
  "ebb.prediction.v1": "prediction.v1.schema.json",
  "ebb.registry.v2": "registry.v2.schema.json",
  "ebb.source-heal.v1": "source-heal.v1.schema.json",
};

function suggestedSchema(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const object = value as Record<string, unknown>;
  if (typeof object.schemaVersion === "string" && Object.hasOwn(knownVersions, object.schemaVersion)) {
    return knownVersions[object.schemaVersion];
  }
  if (object.schemaVersion === 1 && "matches" in object && !("provenance" in object)) return "result.v1.schema.json";
  if ("predictedEnd" in object && "lineVers" in object) return "prediction.v1.schema.json";
  if ("subjectVers" in object && "requires" in object) return "compat.v1.schema.json#/$defs/row";
  if ("recordType" in object && "links" in object) return "site-data.v1.schema.json";
  if ("dataVersion" in object && "ecosystems" in object) return "site-data.v1.schema.json#/$defs/ecosystemsDocument";
  if ("dataVersion" in object && "months" in object) return "site-data.v1.schema.json#/$defs/upcomingDocument";
  if ("dataVersion" in object && "releases" in object) return "site-data.v1.schema.json#/$defs/releasesDocument";
  return undefined;
}

export function validateJson(blocks: readonly Block[], root: string): Outcome[] {
  const ajv = new Ajv2020({ allErrors: true, validateFormats: false });
  const dir = join(root, "schemas");
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".schema.json")) continue;
    const subdir = entry.parentPath.slice(dir.length + 1);
    if (subdir.startsWith("vendor")) continue;
    const name = join(subdir, entry.name);
    const schema = JSON.parse(readFileSync(join(dir, name), "utf8"));
    ajv.addSchema(schema, name);
  }

  return blocks
    .filter((block) => block.kind === "JSON output")
    .map((block) => {
      if (block.marker?.type === "illustrative") {
        return { block, status: "illustrative", detail: block.marker.detail };
      }
      const fail = (detail: string): Outcome => ({ block, status: "failed", detail });
      try {
        const value: unknown = JSON.parse(block.code);
        const schemaName = block.marker?.type === "output" ? block.marker.detail : undefined;
        if (schemaName === undefined) {
          const suggested = suggestedSchema(value);
          return suggested
            ? fail(`Looks like a schema-backed output. Add an example: output ${suggested} marker.`)
            : { block, status: "validated" };
        }
        const validate = ajv.getSchema(schemaName);
        if (!validate) return fail(`Unknown output schema ${schemaName}`);
        if (!validate(value)) return fail(`${schemaName}: ${ajv.errorsText(validate.errors)}`);
        return { block, status: "validated" };
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
    });
}
