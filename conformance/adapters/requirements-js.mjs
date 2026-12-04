import { createInterface } from "node:readline";
import { createCompatibilityReader } from "@velella/ebb/compat";
import { createEbb } from "@velella/ebb/create";
import { baseImageOf } from "@velella/ebb/image-variants";

function lifecycleAnswer({ rules, query: { purl, version, asOf } }) {
  const reader = createEbb({ ecosystems: [rules] });
  const result = reader.check(purl, version, asOf);
  const knownRules = new Map(reader.rulesFor(purl).map((rule) => [rule.id, rule]));
  return {
    status: result.status,
    matches: result.matches.map(({ ruleId, sources, reviewedAt, confidence }) => {
      const rule = knownRules.get(ruleId);
      return {
        ruleId,
        sources,
        reviewedAt,
        confidence: rule.confidence ?? null,
        confidenceNote: rule.confidenceNote ?? null,
        derivedConfidence: rule.confidence === undefined ? confidence : null,
      };
    }),
  };
}

function answer(vector) {
  const { query } = vector;
  switch (query.operation) {
    case "lifecycle":
      return lifecycleAnswer(vector);
    case "compatibility":
      return createCompatibilityReader(vector.tables).supports(
        query.purl,
        query.version,
        query.runtimePurl,
        query.runtimeVersion,
      );
    case "image": {
      const { source: _source, ...result } = baseImageOf(query.purl, query.tag);
      return result;
    }
    default:
      throw new Error(`Unknown requirements operation: ${query.operation}`);
  }
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  process.stdout.write(JSON.stringify(answer(JSON.parse(line))) + "\n");
}
