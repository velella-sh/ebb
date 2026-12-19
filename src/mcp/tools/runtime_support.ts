import { toolError } from "../format.js";
import { EbbError } from "../../errors.js";
import { firstSupporting, supports } from "../../compat.js";
import { readInstalledPackageMeta } from "../package-meta.js";
import type { McpTool, McpToolResult } from "../types.js";

export const runtimeSupportTool: McpTool = {
  definition: {
    name: "runtime_support",
    description:
      'Call to check a framework version against a runtime. Omit version to find the lowest known compatible release. Missing evidence yields unknown. Example: {"purl":"pkg:pypi/django","runtimePurl":"pkg:generic/python","runtimeVersion":"3.13"}.',
    inputSchema: {
      type: "object",
      properties: {
        purl: { type: "string", description: "Package URL of the framework, library, or tool." },
        version: { type: "string", description: "Omit to find the lowest release with recorded support." },
        runtimePurl: { type: "string", description: "Package URL of the runtime or requirement." },
        runtimeVersion: { type: "string", description: "Version of the runtime or requirement." },
      },
      required: ["purl", "runtimePurl", "runtimeVersion"],
    },
    outputSchema: {
      type: "object",
      properties: {
        purl: { type: "string" },
        sourceUrls: { type: "array", items: { type: "string" } },
        status: { type: "string", enum: ["supported", "not-supported", "unknown"] },
        version: { type: "string" },
        row: { type: "object" },
      },
      required: ["status"],
    },
  },
  handler: ({ purl, version, runtimePurl, runtimeVersion }): McpToolResult => {
    try {
      if (
        typeof purl !== "string" ||
        !purl ||
        typeof runtimePurl !== "string" ||
        !runtimePurl ||
        typeof runtimeVersion !== "string" ||
        !runtimeVersion ||
        (version !== undefined && (typeof version !== "string" || !version))
      ) {
        throw new EbbError(
          "invalid-purl",
          "purl, runtimePurl, and runtimeVersion must be non-empty strings, as must version when supplied.",
        );
      }
      const result =
        version === undefined
          ? firstSupporting(purl, runtimePurl, runtimeVersion)
          : supports(purl, version, runtimePurl, runtimeVersion);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: {
          ...result,
          purl,
          ...(version === undefined ? {} : { version }),
          dataVersion: readInstalledPackageMeta().version,
          ...(result.status === "unknown" ? {} : { sourceUrls: [result.row.source.url] }),
        },
        isError: false,
      };
    } catch (error) {
      return toolError(error);
    }
  },
};
