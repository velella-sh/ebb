import { open } from "node:fs/promises";
import { openDependencyGraph } from "../../dependency-graph.js";
import { EbbError } from "../../errors.js";
import { findFirstCleanVersion } from "../../first-clean-version.js";
import { toolError } from "../format.js";
import type { McpTool, McpToolResult } from "../types.js";

export const firstCleanVersionTool: McpTool = {
  definition: {
    name: "first_clean_version",
    description:
      'Call to find the first release of a package that no longer brings in a dependency. Reads a verified local dependency history file, offline. npm, PyPI and Cargo. Example: {"purl":"pkg:npm/express","dependency":"pkg:npm/qs","graph":"ebb-dependency-history.idx","as_of":"2026-12-01"}.',
    inputSchema: {
      type: "object",
      properties: {
        purl: { type: "string", description: "Versionless package URL to walk." },
        dependency: { type: "string", description: "Versionless package URL of the dependency, same registry." },
        graph: {
          type: "string",
          description: "Path to an ebb-dependency-history-<version>.idx file. Verify its signature before use.",
        },
        as_of: { type: "string", description: "UTC day in YYYY-MM-DD format. Defaults to today." },
        asOf: { type: "string", description: "Alias for as_of." },
        pythonEnvironment: {
          type: "object",
          additionalProperties: { type: "string" },
          description: "PEP 508 marker values, such as python_version or sys_platform.",
        },
      },
      required: ["purl", "dependency", "graph"],
    },
    outputSchema: {
      type: "object",
      properties: {
        purl: { type: "string" },
        dependency: { type: "string" },
        asOf: { type: "string" },
        status: { enum: ["dropped", "unverified", "never-dropped", "never-present", "unknown"] },
        firstClean: { type: ["string", "null"] },
        reintroduced: { type: "array", items: { type: "string" } },
        releases: { type: "array" },
        reason: { enum: ["unsupported-registry", "history-unavailable", "no-recorded-release-at-date"] },
      },
      required: ["purl", "dependency", "asOf", "status", "firstClean", "reintroduced", "releases"],
    },
  },
  handler: async (args: Record<string, unknown>): Promise<McpToolResult> => {
    try {
      const [purl, dependency, path] = ["purl", "dependency", "graph"].map((key) => {
        const value = args[key];
        if (typeof value !== "string" || !value.trim())
          throw new EbbError(
            key === "graph" ? "data-unavailable" : "invalid-purl",
            `${key} must be a non-empty string.`,
          );
        return value.trim();
      }) as [string, string, string];
      const day = args.as_of ?? args.asOf;
      const environment = Object.fromEntries(
        Object.entries((args.pythonEnvironment ?? {}) as object).filter(([, value]) => typeof value === "string"),
      ) as Record<string, string>;

      const file = await open(path, "r");
      try {
        const graph = await openDependencyGraph({
          size: (await file.stat()).size,
          async read(offset, length) {
            const bytes = new Uint8Array(length);
            const { bytesRead } = await file.read(bytes, 0, length, offset);
            return bytes.subarray(0, bytesRead);
          },
        });
        const result = await findFirstCleanVersion(graph, purl, {
          dependency,
          asOf: typeof day === "string" ? day.trim() : new Date().toISOString().slice(0, 10),
          pythonEnvironment: environment,
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
          isError: false,
        };
      } finally {
        await file.close();
      }
    } catch (err) {
      return toolError(err);
    }
  },
};
