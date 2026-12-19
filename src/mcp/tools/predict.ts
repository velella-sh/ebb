import { toolError } from "../format.js";
import { EbbError } from "../../errors.js";
import { predictEol } from "../../predict.js";
import { readInstalledPackageMeta } from "../package-meta.js";
import type { McpTool } from "../types.js";

export const predictTool: McpTool = {
  definition: {
    name: "predict_eol",
    description:
      'Call for a planning estimate when no end date has been announced. Returns a range with confidence and sources, or null if no estimate applies. Example: {"purl":"pkg:generic/golang","version":"1.26.0"}.',
    inputSchema: {
      type: "object",
      properties: { purl: { type: "string" }, version: { type: "string" } },
      required: ["purl", "version"],
    },
    outputSchema: {
      type: "object",
      properties: {
        purl: { type: "string" },
        version: { type: "string" },
        prediction: { type: ["object", "null"] },
        sourceUrls: { type: "array", items: { type: "string" } },
      },
      required: ["prediction"],
    },
  },
  handler({ purl, version }) {
    try {
      if (typeof purl !== "string" || !purl.trim()) {
        return toolError(new EbbError("invalid-purl", "A PURL is required for prediction."));
      }
      if (typeof version !== "string" || !version.trim()) {
        return toolError(
          new EbbError("invalid-version", `A version is required to predict the deadline for "${purl}".`),
        );
      }
      const result = { prediction: predictEol(purl, version.trim()) };
      return {
        isError: false,
        structuredContent: {
          ...result,
          purl,
          version: version.trim(),
          dataVersion: result.prediction?.dataVersion ?? readInstalledPackageMeta().version,
          ...(result.prediction ? { sourceUrls: result.prediction.evidence.map(({ url }) => url) } : {}),
        },
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError(error);
    }
  },
};
