import { createInterface } from "node:readline";
import { setDataLoader } from "@velella/ebb/data/load";
import { REGISTRY_V2_SCHEMA_VERSION, type RegistryV2Rule } from "@velella/ebb/registry";
import { enrichSbom } from "@velella/ebb/sbom/index";

const namespace = "ebb:lifecycle:";

interface Property {
  name: string;
  value: string;
}
interface Recommendation {
  ruleId?: string;
  [key: string]: unknown;
}
interface Finding {
  ruleId: string;
  evidenceUrls: string[];
  replacement?: Recommendation;
}
interface Request {
  format: "cyclonedx" | "spdx-2" | "spdx-3";
  operation: string;
  document: any;
  rules: RegistryV2Rule[];
  timestamp: string;
}

function readCycloneDx(document: { components: Array<{ properties?: Property[] }> }): Finding[] {
  return document.components.flatMap(({ properties = [] }) =>
    properties
      .filter(({ name }) => name === `${namespace}ruleId`)
      .map(({ value: ruleId }): Finding => {
        const evidenceUrls = properties
          .filter(({ name }) => name === `${namespace}evidenceUrl`)
          .map(({ value }) => JSON.parse(value) as { ruleId: string; url: string })
          .filter((entry) => entry.ruleId === ruleId)
          .map(({ url }) => url);
        const replacement = properties
          .filter(({ name }) => name === `${namespace}replacement`)
          .map(({ value }) => JSON.parse(value) as Recommendation)
          .find((entry) => entry.ruleId === ruleId);
        if (!replacement) return { ruleId, evidenceUrls };
        const { ruleId: _, ...recommendation } = replacement;
        return { ruleId, evidenceUrls, replacement: recommendation };
      }),
  );
}

function readSpdx(format: string, document: any): Finding[] {
  const values: string[] =
    format === "spdx-2"
      ? document.packages.flatMap(({ annotations = [] }: { annotations?: Array<{ annotationType: string; comment: string }> }) =>
          annotations.filter(({ annotationType }) => annotationType === "OTHER").map(({ comment }) => comment),
        )
      : document["@graph"]
          .filter(
            ({ type, contentType }: { type: string; contentType: string }) =>
              type === "Annotation" && contentType === "application/json",
          )
          .map(({ statement }: { statement: string }) => statement);
  return values.flatMap((value): Finding[] => {
    try {
      const { profile, ruleId, evidenceUrls, replacement } = JSON.parse(value) as Finding & { profile: string };
      return profile === namespace ? [{ ruleId, evidenceUrls, ...(replacement ? { replacement } : {}) }] : [];
    } catch {
      return [];
    }
  });
}

function parsePrediction(value: unknown, profile: string): unknown[] {
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value) as { profile?: string; prediction?: any } & Record<string, any>;
    const prediction = profile === "property" ? parsed : parsed.profile === `${namespace}prediction` ? parsed.prediction : undefined;
    return prediction && typeof prediction.purl === "string" && typeof prediction.line === "string" && prediction.predictedEnd ? [prediction] : [];
  } catch {
    return [];
  }
}

function readPredictions(format: string, document: any): unknown[] {
  if (format === "cyclonedx") {
    return (document.components ?? []).flatMap(({ properties = [] }: { properties?: Property[] }) =>
      properties.filter(({ name }) => name === `${namespace}prediction`).flatMap(({ value }) => parsePrediction(value, "property")),
    );
  }
  if (format === "spdx-2") {
    return document.packages.flatMap(({ annotations = [] }: { annotations?: Array<{ comment: string }> }) =>
      annotations.flatMap(({ comment }) => parsePrediction(comment, "statement")),
    );
  }
  return document["@graph"]
    .filter(({ type }: { type: string }) => type === "Annotation")
    .flatMap(({ statement }: { statement: string }) => parsePrediction(statement, "statement"));
}

function answer({ format, operation, document, rules, timestamp }: Request): unknown {
  if (operation === "read-predictions") return readPredictions(format, document);
  if (operation === "read") {
    return format === "cyclonedx" ? readCycloneDx(document) : readSpdx(format, document);
  }
  const readSync = (path: string) => {
    const ecosystem = path.replace(/^registry\//u, "").replace(/\.json$/u, "");
    return {
      schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
      ecosystem,
      rules: rules.filter((rule) => rule.ecosystem === ecosystem),
    };
  };
  setDataLoader({ readSync, read: async (path: string) => readSync(path) } as Parameters<typeof setDataLoader>[0]);
  return enrichSbom(document, format === "cyclonedx" ? format : "spdx", new Date(timestamp)).document;
}

for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify(answer(JSON.parse(line) as Request)));
}
