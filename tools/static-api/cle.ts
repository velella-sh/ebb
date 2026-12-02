import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { exportCle } from "../../src/export/cle.js";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";

export interface ClePage {
  $schema: string;
  identifier: string | string[];
  updatedAt: string;
  next?: string;
  events: Array<{
    id: number;
    type: string;
    effective: string;
    published: string;
    versions?: Array<{ range: string }>;
    supportId?: string;
    eventId?: number;
  }>;
  definitions?: { support?: Array<{ id: string; description: string; url?: string }> };
}

/** Compile the unmodified TC54 schema. CLE timestamps are required to be UTC. */
export async function cleValidator(root = ".") {
  const schema = JSON.parse(await readFile(resolve(root, "schemas/vendor/cle-1.0.0.schema.json"), "utf8")) as object;
  return new Ajv2020({
    allErrors: true,
    strict: false,
    formats: {
      uri: (value: string) => URL.canParse(value),
      iri: (value: string) => URL.canParse(value),
      "date-time": (value: string) =>
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u.test(value) &&
        isIsoDate(value.slice(0, 10)) &&
        Number.isFinite(Date.parse(value)) &&
        value.slice(11, 13) !== "24",
    },
  }).compile<ClePage>(schema);
}

/** Choose the sole projection for a static component document. */
export function projectCle(identifier: string, rules: readonly RegistryV2Rule[]) {
  return exportCle(rules.map((rule) => ({ ...rule, purl: identifier }))).documents[0];
}
