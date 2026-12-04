import { createInterface } from "node:readline";
import { setDataLoader } from "@velella/ebb/data/load";
import { REGISTRY_V2_SCHEMA_VERSION } from "@velella/ebb/registry";
import { enrichSbom } from "@velella/ebb/sbom/index";

const namespace = "ebb:lifecycle:";

function readCycloneDx(document) {
  return document.components.flatMap(({ properties = [] }) =>
    properties
      .filter(({ name }) => name === namespace + "ruleId")
      .map(({ value: ruleId }) => {
        const evidenceUrls = properties
          .filter(({ name }) => name === namespace + "evidenceUrl")
          .map(({ value }) => JSON.parse(value))
          .filter((entry) => entry.ruleId === ruleId)
          .map(({ url }) => url);
        const replacement = properties
          .filter(({ name }) => name === namespace + "replacement")
          .map(({ value }) => JSON.parse(value))
          .find((entry) => entry.ruleId === ruleId);
        if (!replacement) return { ruleId, evidenceUrls };
        const { ruleId: _, ...recommendation } = replacement;
        return { ruleId, evidenceUrls, replacement: recommendation };
      }),
  );
}

function readSpdx(format, document) {
  const values = format === "spdx-2"
    ? document.packages.flatMap(({ annotations = [] }) =>
        annotations.filter(({ annotationType }) => annotationType === "OTHER").map(({ comment }) => comment),
      )
    : document["@graph"]
        .filter(({ type, contentType }) => type === "Annotation" && contentType === "application/json")
        .map(({ statement }) => statement);
  return values.flatMap((value) => {
    try {
      const { profile, ruleId, evidenceUrls, replacement } = JSON.parse(value);
      return profile === namespace ? [{ ruleId, evidenceUrls, ...(replacement ? { replacement } : {}) }] : [];
    } catch {
      return [];
    }
  });
}

function answer({ format, operation, document, rules, timestamp }) {
  if (operation === "read") {
    return format === "cyclonedx" ? readCycloneDx(document) : readSpdx(format, document);
  }
  const readSync = (path) => {
    const ecosystem = path.replace(/^registry\//u, "").replace(/\.json$/u, "");
    return {
      schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
      ecosystem,
      rules: rules.filter((rule) => rule.ecosystem === ecosystem),
    };
  };
  setDataLoader({ readSync, read: async (path) => readSync(path) });
  return enrichSbom(document, format === "cyclonedx" ? format : "spdx", new Date(timestamp)).document;
}

for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify(answer(JSON.parse(line))));
}
