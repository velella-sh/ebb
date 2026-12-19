import { EbbError } from "../../errors.js";
import { asOf, checkAll, type CheckAllItem } from "../../index.js";
import { formatCheckAllResult, toolError, withLifecycleFields } from "../format.js";
import type { McpTool, McpToolResult } from "../types.js";
import { extractPurlAndVersion } from "./check.js";
import { isIsoDate } from "../../registry.js";

export function normalizeBatchItems(rawList: unknown): CheckAllItem[] {
  if (!Array.isArray(rawList)) {
    return [];
  }

  const items: CheckAllItem[] = [];

  for (const raw of rawList) {
    if (typeof raw === "string") {
      const { purl, version } = extractPurlAndVersion(raw);
      items.push({ purl, version: version ?? "" });
    } else if (typeof raw === "object" && raw !== null) {
      const obj = raw as Record<string, unknown>;
      const purlArg = typeof obj.purl === "string" ? obj.purl : "";
      const versionArg = typeof obj.version === "string" ? obj.version : undefined;
      const { purl, version } = extractPurlAndVersion(purlArg, versionArg);
      items.push({ purl, version: version ?? "" });
    }
  }

  return items;
}

export const checkAllTool: McpTool = {
  definition: {
    name: "check_all",
    description:
      'Call to audit multiple versions. Supply versioned PURLs or objects with purl and version. Results preserve input order, including individual errors. Example: {"items":["pkg:npm/request@2.88.2",{"purl":"node","version":"18.0.0"}]}.',
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            oneOf: [
              {
                type: "string",
                description: "PURL with embedded version e.g. 'pkg:npm/request@2.88.2'",
              },
              {
                type: "object",
                properties: {
                  purl: { type: "string" },
                  version: { type: "string" },
                },
                required: ["purl"],
              },
            ],
          },
          description: "List of package URLs (e.g. 'pkg:npm/request@2.88.2') or objects to check in batch.",
        },
        purls: {
          type: "array",
          items: {
            oneOf: [
              {
                type: "string",
                description: "PURL with embedded version e.g. 'pkg:npm/request@2.88.2'",
              },
              {
                type: "object",
                properties: {
                  purl: { type: "string" },
                  version: { type: "string" },
                },
                required: ["purl"],
              },
            ],
          },
          description: "Alias for items.",
        },
        as_of: {
          type: "string",
          description: "Optional reference date in YYYY-MM-DD format for time-travel lifecycle evaluation.",
        },
        asOf: {
          type: "string",
          description: "Alias for as_of.",
        },
      },
    },
    outputSchema: {
      type: "object",
      properties: {
        results: { type: "array" },
        summary: { type: "object" },
        provenance: { type: "object" },
        sourceUrls: { type: "array", items: { type: "string" } },
      },
      required: ["results", "summary", "provenance"],
    },
  },
  handler: (args: Record<string, unknown>): McpToolResult => {
    const rawList = Array.isArray(args.items) ? args.items : Array.isArray(args.purls) ? args.purls : null;
    if (!rawList) {
      return toolError(
        new EbbError(
          "invalid-purl",
          "'items' or 'purls' parameter is required and must be an array of package URLs or items.",
        ),
      );
    }

    const asOfArg =
      typeof args.as_of === "string" ? args.as_of.trim() : typeof args.asOf === "string" ? args.asOf.trim() : undefined;

    if (asOfArg !== undefined && !isIsoDate(asOfArg)) {
      return toolError(new EbbError("invalid-date", `'as_of' must be a valid date (YYYY-MM-DD), got "${asOfArg}".`));
    }

    try {
      const items = normalizeBatchItems(rawList);
      const rawResult = asOfArg ? asOf(asOfArg).checkAll(items) : checkAll(items);
      const result = formatCheckAllResult(rawResult);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
        structuredContent: {
          ...result,
          sourceUrls: result.provenance.sources,
          results: result.results.map((entry) => ("provenance" in entry ? withLifecycleFields(entry) : entry)),
        },
        isError: false,
      };
    } catch (err) {
      return toolError(err);
    }
  },
};
