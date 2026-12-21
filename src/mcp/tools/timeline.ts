import { toolError } from "../format.js";
import { EbbError } from "../../errors.js";
import { timeline } from "../../index.js";
import type { McpTool, McpToolResult } from "../types.js";
import { isIsoDate } from "../../registry.js";
import { parsePurl } from "../../purl.js";

export const timelineTool: McpTool = {
  definition: {
    name: "timeline",
    description:
      'Call to inspect the operational consequences of lifecycle milestones for one component version. Returns evidence-linked milestones and per-operation statuses as of a UTC day. Example: {"purl":"pkg:generic/aws-lambda-runtime/nodejs22.x","version":"1.0.0","as_of":"2027-08-01"}.',
    inputSchema: {
      type: "object",
      properties: {
        purl: {
          type: "string",
          description: "Package URL (e.g. 'pkg:generic/aws-lambda-runtime/nodejs22.x').",
        },
        version: {
          type: "string",
          description: "Version string to evaluate (e.g. '1.0.0').",
        },
        as_of: {
          type: "string",
          description: "Reference date in YYYY-MM-DD format.",
        },
        asOf: {
          type: "string",
          description: "Alias for as_of.",
        },
      },
      required: ["purl", "version"],
    },
    outputSchema: {
      type: "object",
      properties: {
        schemaVersion: { type: "string" },
        query: { type: "object" },
        milestones: { type: "array" },
        operations: { type: "array" },
        asOf: { type: "string" },
        sourceUrls: { type: "array", items: { type: "string" } },
      },
      required: ["schemaVersion", "query", "milestones", "operations", "sourceUrls"],
    },
  },
  handler: (args: Record<string, unknown>): McpToolResult => {
    const purl = typeof args.purl === "string" ? args.purl.trim() : "";
    const version = typeof args.version === "string" ? args.version.trim() : "";
    const asOfArg =
      typeof args.as_of === "string" ? args.as_of.trim() : typeof args.asOf === "string" ? args.asOf.trim() : undefined;

    if (!purl) {
      return toolError(new EbbError("invalid-purl", "'purl' parameter is required and must not be empty."));
    }
    if (!version) {
      return toolError(new EbbError("invalid-version", "'version' parameter is required and must not be empty."));
    }
    if (asOfArg !== undefined && !isIsoDate(asOfArg)) {
      return toolError(new EbbError("invalid-date", `'as_of' must be a valid date (YYYY-MM-DD), got "${asOfArg}".`));
    }

    try {
      if (purl.toLowerCase().startsWith("pkg:")) parsePurl(purl);
      const doc = timeline(purl, version, asOfArg ? { asOf: asOfArg } : undefined);
      const result = {
        schemaVersion: doc.schemaVersion,
        query: doc.query,
        milestones: doc.milestones,
        operations: doc.operations,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: {
          ...result,
          asOf: doc.query.asOf,
          sourceUrls: Array.from(new Set(doc.milestones.map(({ source }) => source.url))),
        },
        isError: false,
      };
    } catch (err) {
      return toolError(err);
    }
  },
};
