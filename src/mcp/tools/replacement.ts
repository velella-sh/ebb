import { formatCheckResult, withLifecycleFields, toolError } from "../format.js";
import { EbbError } from "../../errors.js";
import { check, replacementFor } from "../../index.js";
import type { McpTool, McpToolResult } from "../types.js";
import { extractPurlAndVersion } from "./check.js";

export const replacementForTool: McpTool = {
  definition: {
    name: "replacement_for",
    description:
      'Call for migration options for a specific version. Distinguishes successors, alternatives, upgrades and documented absence. Inspect structured matches for sources and migration steps. Example: {"purl":"pkg:npm/request","version":"2.88.2"}.',
    inputSchema: {
      type: "object",
      properties: {
        purl: {
          type: "string",
          description:
            "Package URL (e.g. 'pkg:npm/request@2.88.2', 'pkg:npm/request') or bare product name (e.g. 'node', 'django').",
        },
        version: {
          type: "string",
          description: "Version string (e.g. '2.88.2'). If omitted, version embedded in the PURL is used.",
        },
      },
      required: ["purl"],
    },
    outputSchema: {
      type: "object",
      properties: {
        purl: { type: "string" },
        version: { type: "string" },
        replacement: { type: ["string", "null"] },
        noSuccessor: {
          type: "object",
          properties: {
            reason: { type: "string", enum: ["vendor-names-none", "removed-without-replacement"] },
            source: { type: "string", format: "uri" },
          },
          required: ["reason", "source"],
        },
        replacements: {
          type: "array",
          items: {
            type: "object",
            properties: {
              purl: { type: "string" },
              vers: { type: "string" },
              name: { type: "string" },
              kind: { type: "string", enum: ["successor", "alternative", "upgrade"] },
              note: { type: "string" },
            },
            required: ["purl", "name", "kind"],
          },
        },
      },
      required: ["purl", "version"],
    },
  },
  handler: (args: Record<string, unknown>): McpToolResult => {
    const purlArg = typeof args.purl === "string" ? args.purl : "";
    if (!purlArg.trim()) {
      return toolError(new EbbError("invalid-purl", "'purl' parameter is required and must not be empty."));
    }

    const explicitVersion = typeof args.version === "string" ? args.version : undefined;
    const { purl, version } = extractPurlAndVersion(purlArg, explicitVersion);

    if (!version) {
      return toolError(
        new EbbError(
          "invalid-version",
          `A version is required to find a replacement for "${purl}". Provide it in the PURL (e.g. "${purl}@<version>") or pass the "version" argument.`,
        ),
      );
    }

    try {
      const { matches, sourceUrls } = withLifecycleFields(formatCheckResult(check(purl, version)));
      const payload = { purl, version, ...replacementFor(purl, version, { details: true }) };
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(payload, null, 2),
          },
        ],
        structuredContent: { ...payload, matches, sourceUrls },
        isError: false,
      };
    } catch (err) {
      return toolError(err);
    }
  },
};
