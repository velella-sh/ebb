import { decisionDiff, formatDecisionDiffText } from "../../decision-diff.js";
import type { SupportContext } from "../../support-context.js";
import { toolError } from "../format.js";
import type { McpTool, McpToolResult } from "../types.js";

const text = (value: unknown) => (typeof value === "string" ? value : "");

export const decisionDiffTool: McpTool = {
  definition: {
    name: "decision_diff",
    description:
      'Call to explain why a lifecycle verdict differs: elapsed time, revised evidence, or both. Evaluates one version on two days against two local snapshots, offline. Example: {"purl":"pkg:npm/request","version":"2.88.2","from":"2026-06-01","to":"2026-07-01","fromData":"bundled","toData":"bundled"}.',
    inputSchema: {
      type: "object",
      properties: {
        purl: { type: "string", description: "Package URL or product name." },
        version: { type: "string", description: "Exact version, unless embedded in the PURL." },
        from: { type: "string", description: "First day (YYYY-MM-DD)." },
        to: { type: "string", description: "Second day (YYYY-MM-DD)." },
        fromData: {
          type: "string",
          description: "First snapshot: 'bundled', a cached data version, or an ebb.registry.v2 JSON file.",
        },
        toData: { type: "string", description: "Second snapshot, in the same forms." },
        context: { type: "object", description: "Optional support context, as for check()." },
        format: { type: "string", enum: ["text", "json"], description: "Output format: 'text' (default) or 'json'." },
      },
      required: ["purl", "from", "to", "fromData", "toData"],
    },
    outputSchema: {
      type: "object",
      properties: {
        schemaVersion: { type: "string" },
        engine: { type: "object" },
        query: { type: "object" },
        snapshots: { type: "object" },
        evaluations: { type: "object" },
        effect: { type: "string" },
        interaction: { type: "boolean" },
        reasons: { type: "array" },
        explanation: { type: "string" },
        ruleChanges: { type: "object" },
      },
      required: ["schemaVersion", "evaluations", "effect", "reasons", "explanation"],
    },
  },
  handler: async (args: Record<string, unknown>): Promise<McpToolResult> => {
    try {
      const result = decisionDiff({
        purl: text(args.purl),
        ...(text(args.version) && { version: text(args.version) }),
        ...(args.context !== undefined && { context: args.context as SupportContext }),
        from: text(args.from),
        to: text(args.to),
        snapshots: { from: text(args.fromData), to: text(args.toData) },
      });
      return {
        content: [
          {
            type: "text",
            text: args.format === "json" ? JSON.stringify(result, null, 2) : formatDecisionDiffText(result),
          },
        ],
        structuredContent: { ...result, dataVersion: result.snapshots.to.version },
        isError: false,
      };
    } catch (err) {
      return toolError(err);
    }
  },
};
