import type { McpResource } from "../types.js";
import { cutoffData } from "./cutoff-data.js";

const string = { type: "string" };
const event = { ruleId: string, purl: string, event: string, deadline: string, source: string };
const properties = {
  model: string,
  cutoff: string,
  cutoffKind: { type: "string", enum: ["training", "knowledge"] },
  cutoffSource: string,
  dataVersion: string,
  asOf: string,
  total: { type: "integer" },
  truncated: { type: "boolean" },
  events: { type: "array", items: { type: "object", required: Object.keys(event), properties: event } },
};

export const cutoffResources: McpResource[] = Object.entries(cutoffData).map(([model, text]) => {
  const uri = "ebb://cutoff/" + model;
  const mimeType = "application/json";
  return {
    definition: { uri, name: "Lifecycle events after the declared cutoff for " + model, mimeType },
    contentSchema: { type: "object", required: Object.keys(properties), properties },
    handler: () => ({ contents: [{ uri, mimeType, text }] }),
  };
});
