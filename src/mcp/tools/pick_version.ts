import { ruleEvidence, toolError } from "../format.js";
import { EbbError } from "../../errors.js";
import { rulesFor, supportedVersions } from "../../index.js";
import type { SupportedVersionsResult } from "../../pick-version.js";
import type { McpTool, McpToolResult } from "../types.js";

function summary(result: SupportedVersionsResult): string {
  const lines = result.lines.map((line) => line.id).join(", ") || "none";
  const recommended = result.recommendation?.lineId ?? "none";
  return [
    `${result.purl ?? "unknown"} as of ${result.asOf}`,
    `complete: ${result.complete ? "yes" : "no"}`,
    `lines: ${lines}`,
    `recommended: ${recommended}`,
    result.reason,
    ...result.notes,
  ].join("\n");
}

export const pickVersionTool: McpTool = {
  definition: {
    name: "pick_version",
    description:
      'Call before choosing a runtime or a major version. Compare known release lines, sources and coverage gaps. A recommendation may be absent. Example: {"purl":"node","as_of":"2026-11-15"}.',
    inputSchema: {
      type: "object",
      properties: {
        purl: {
          type: "string",
          description: "Package URL (e.g. 'pkg:generic/nodejs') or bare product name (e.g. 'node', 'python').",
        },
        as_of: {
          type: "string",
          description: "Optional reference date YYYY-MM-DD. When set, the system clock is not read.",
        },
      },
      required: ["purl"],
    },
    outputSchema: {
      type: "object",
      properties: {
        purl: { type: ["string", "null"] },
        asOf: { type: "string" },
        lines: { type: "array" },
        recommendation: { type: ["object", "null"] },
        reason: { type: "string" },
        complete: { type: "boolean" },
        notes: { type: "array" },
      },
      required: ["lines", "complete"],
    },
  },
  handler: (args: Record<string, unknown>): McpToolResult => {
    const purlArg = typeof args.purl === "string" ? args.purl.trim() : "";
    if (!purlArg) {
      return toolError(new EbbError("invalid-purl", "'purl' parameter is required and must not be empty."));
    }

    const asOf = args.as_of;
    if (asOf !== undefined && typeof asOf !== "string") {
      return toolError(new EbbError("invalid-date", "'as_of' must be a date string (YYYY-MM-DD)."));
    }
    const ltsOnly = args.lts_only;
    if (ltsOnly !== undefined && typeof ltsOnly !== "boolean") {
      return toolError(new EbbError("invalid-purl", "'lts_only' must be a boolean."));
    }
    try {
      const result = supportedVersions(purlArg, {
        ...(asOf === undefined ? {} : { asOf }),
        ...(ltsOnly === true ? { ltsOnly: true } : {}),
      });
      const rules = result.purl ? rulesFor(result.purl) : [];
      const lines = result.lines.map((line) => {
        const rule = rules.find((r) => r.id === line.ruleId);
        return rule
          ? {
              ...line,
              ...ruleEvidence(rule),
              sources: rule.sources,
              reviewedAt: rule.provenance.reviewedAt,
              replacement: rule.replacement ?? null,
            }
          : line;
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ summary: summary(result), ...result, lines }, null, 2),
          },
        ],
        structuredContent: {
          purl: result.purl,
          asOf: result.asOf,
          lines,
          sourceUrls: [...new Set(lines.flatMap((line) => ("sources" in line ? line.sources.map((s) => s.url) : [])))],
          recommendation: result.recommendation,
          reason: result.reason,
          complete: result.complete,
          notes: result.notes,
        },
        isError: false,
      };
    } catch (err) {
      return toolError(err);
    }
  },
};
