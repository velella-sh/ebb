import { ruleEvidence, evidenceRule, toolError } from "../format.js";
import { EbbError } from "../../errors.js";
import { sourcesOf } from "../../index.js";
import type { McpTool, McpToolResult } from "../types.js";
import { isIsoDate } from "../../registry.js";

export const sourcesTool: McpTool = {
  definition: {
    name: "sources_of",
    description:
      'Call with a rule ID to inspect citations, recorded source health, available archives, review history and migration guidance. Example: {"ruleId":"npm.package.request.deprecated"}.',
    inputSchema: {
      type: "object",
      properties: {
        ruleId: {
          type: "string",
          description: "ID of the lifecycle rule (e.g. 'npm.package.request.deprecated').",
        },
        as_of: {
          type: "string",
          description: "Optional reference date in YYYY-MM-DD format for time-travel evaluation.",
        },
        asOf: {
          type: "string",
          description: "Alias for as_of.",
        },
      },
      required: ["ruleId"],
    },
    outputSchema: {
      type: "object",
      properties: {
        ruleId: { type: "string" },
        purl: { type: "string" },
        ecosystem: { type: "string" },
        name: { type: "string" },
        status: { type: "string" },
        sources: { type: "array" },
        singleSource: {
          type: "object",
          properties: {
            reason: { enum: ["sole-publisher", "second-source-unavailable"] },
            note: { type: "string" },
          },
          required: ["reason", "note"],
        },
        sourceUrls: { type: "array", items: { type: "string" } },
        reviewer: { type: ["string", "null"] },
        reviewedAt: { type: ["string", "null"] },
        reviewDue: { type: "string" },
        checks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              check: { type: "string" },
              result: { type: "string" },
              at: { type: "string" },
              tool: { type: "string" },
            },
            required: ["check", "result", "at", "tool"],
          },
        },
      },
      required: ["ruleId", "sources"],
    },
  },
  handler: (args: Record<string, unknown>): McpToolResult => {
    const ruleId = typeof args.ruleId === "string" ? args.ruleId.trim() : "";
    if (!ruleId) {
      return toolError(
        new EbbError("rule-not-found", "Missing required parameter 'ruleId'."),
        "Pass a rule ID returned by ebb rules.",
      );
    }

    const asOfArg =
      typeof args.as_of === "string" ? args.as_of.trim() : typeof args.asOf === "string" ? args.asOf.trim() : undefined;

    if (asOfArg !== undefined && !isIsoDate(asOfArg)) {
      return toolError(new EbbError("invalid-date", `'as_of' must be a valid date (YYYY-MM-DD), got "${asOfArg}".`));
    }

    try {
      const source = sourcesOf(ruleId, { asOf: asOfArg });
      const result = { ...source, ...ruleEvidence(evidenceRule(source.ecosystem, ruleId)) };
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
        structuredContent: { ...result, sourceUrls: result.sources.map(({ url }) => url) },
        isError: false,
      };
    } catch (err) {
      return toolError(err);
    }
  },
};
