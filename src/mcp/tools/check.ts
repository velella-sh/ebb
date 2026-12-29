import { EbbError } from "../../errors.js";
import { asOf, check, checkRange, type CheckResult } from "../../index.js";
import { formatCheckResult, toolError, withLifecycleFields } from "../format.js";
import type { McpTool, McpToolResult } from "../types.js";
import { isIsoDate } from "../../registry.js";
import { purlToEcosystems } from "../../data/load.js";
import { loadDataFileSync } from "../../data-source.js";

export function extractPurlAndVersion(
  purlInput: string,
  explicitVersion?: string,
): { purl: string; version?: string | undefined } {
  const trimmedPurl = purlInput.trim();
  if (explicitVersion && explicitVersion.trim()) {
    const atIdx = trimmedPurl.lastIndexOf("@");
    const cleanPurl =
      atIdx !== -1 && trimmedPurl.toLowerCase().startsWith("pkg:") ? trimmedPurl.slice(0, atIdx) : trimmedPurl;
    return { purl: cleanPurl, version: explicitVersion.trim() };
  }

  const atIdx = trimmedPurl.lastIndexOf("@");
  if (atIdx !== -1 && trimmedPurl.toLowerCase().startsWith("pkg:")) {
    const cleanPurl = trimmedPurl.slice(0, atIdx);
    const ver = trimmedPurl.slice(atIdx + 1);
    return { purl: cleanPurl, version: ver || undefined };
  }

  return { purl: trimmedPurl, version: undefined };
}

function getEcosystemRuleCount(purl: string): { ecosystem: string; count: number } {
  try {
    const ecosystems = purlToEcosystems(purl);
    const primary = ecosystems[0] ?? "unknown";
    if (primary && primary !== "unknown") {
      const data = loadDataFileSync(`registry/${primary}.json`) as { rules?: unknown[] };
      return { ecosystem: primary, count: data.rules?.length ?? 0 };
    }
  } catch {
    // fallback if data cannot be loaded
  }
  return { ecosystem: "unknown", count: 0 };
}

export const checkTool: McpTool = {
  definition: {
    name: "check",
    description:
      'Call before installing or upgrading a specific version. Pass a versioned PURL or supply version separately. Matches include sources and available migration guidance. Unknown coverage does not establish support. Example: {"purl":"pkg:npm/request@2.88.2"}.',
    inputSchema: {
      type: "object",
      properties: {
        purl: {
          type: "string",
          description:
            "Package URL (e.g. 'pkg:npm/request@2.88.2', 'pkg:npm/request', 'pkg:pypi/django@1.11') or bare product name (e.g. 'node', 'django').",
        },
        version: {
          type: "string",
          description:
            "Version (e.g. '2.88.2') or VERS range (e.g. 'vers:npm/>=2.0.0|<3.0.0') to check. If omitted, version embedded in the PURL is used.",
        },
        as_of: {
          type: "string",
          description: "Optional reference date in YYYY-MM-DD format to compute daysLeft relative to.",
        },
        asOf: {
          type: "string",
          description: "Alias for as_of.",
        },
      },
      required: ["purl"],
    },
    outputSchema: {
      type: "object",
      properties: {
        schemaVersion: { type: "number" },
        status: { type: "string" },
        version: { type: "string" },
        range: { type: "string" },
        purl: { type: "string" },
        asOf: { type: "string" },
        sourceUrls: { type: "array", items: { type: "string" } },
        matches: {
          type: "array",
          items: {
            type: "object",
            properties: {
              canonicalUrl: { type: "string", format: "uri" },
              date: { type: ["string", "null"], description: "Deprecated alias for deadline." },
              deadline: { type: ["string", "null"] },
              consequences: { type: "object" },
            },
          },
        },
        provenance: { type: "object" },
        message: { type: "string" },
        ecosystem: { type: "string" },
        ecosystemRules: { type: "number" },
        verificationAdvice: { type: "string" },
      },
      required: ["status", "matches"],
    },
  },
  handler: (args: Record<string, unknown>): McpToolResult => {
    const purlArg = typeof args.purl === "string" ? args.purl : "";
    if (!purlArg.trim()) {
      return toolError(new EbbError("invalid-purl", "'purl' parameter is required and must not be empty."));
    }

    const explicitVersion = typeof args.version === "string" ? args.version : undefined;
    const asOfArg =
      typeof args.as_of === "string" ? args.as_of.trim() : typeof args.asOf === "string" ? args.asOf.trim() : undefined;

    if (asOfArg !== undefined && !isIsoDate(asOfArg)) {
      return toolError(new EbbError("invalid-date", `'as_of' must be a valid date (YYYY-MM-DD), got "${asOfArg}".`));
    }

    const { purl, version } = extractPurlAndVersion(purlArg, explicitVersion);

    if (!version) {
      return toolError(
        new EbbError(
          "invalid-version",
          `A version is required to check "${purl}". Provide it in the PURL (e.g. "${purl}@<version>") or pass the "version" argument.`,
        ),
      );
    }

    try {
      if (version.startsWith("vers:")) {
        // A range result differs from a version result only in its status values, which formatting keeps as is.
        const judged = checkRange(purl, version, asOfArg ? { asOf: asOfArg } : {});
        const range = formatCheckResult(judged as unknown as CheckResult);
        return {
          content: [{ type: "text", text: JSON.stringify(range, null, 2) }],
          structuredContent: { ...withLifecycleFields(range) },
          isError: false,
        };
      }

      const rawResult = asOfArg ? asOf(asOfArg).check(purl, version) : check(purl, version);
      const result = formatCheckResult(rawResult);

      if (rawResult.status === "no-data") {
        const ecoInfo = getEcosystemRuleCount(purl);
        const unknownMessage =
          rawResult.reason === "before-oldest-line"
            ? `Version ${version} is older than the oldest finished release line Ebb knows for this component (${purl}). This is not proof of support. Ebb knows ${ecoInfo.count} rules for the ${ecoInfo.ecosystem} ecosystem.`
            : rawResult.reason === "support-not-stated"
              ? `The vendor does not say whether version ${version} of ${purl} is supported (${rawResult.supportStatement?.url}). This is not proof of support.`
              : `Ebb has no rule for this component (${purl}). This is not proof of support. Ebb knows ${ecoInfo.count} rules for the ${ecoInfo.ecosystem} ecosystem.`;
        const payload = {
          ...result,
          message: unknownMessage,
          ecosystem: ecoInfo.ecosystem,
          ecosystemRules: ecoInfo.count,
        };
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(payload, null, 2),
            },
          ],
          structuredContent: withLifecycleFields(payload),
          isError: false,
        };
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
        structuredContent: { ...withLifecycleFields(result) },
        isError: false,
      };
    } catch (err) {
      return toolError(err);
    }
  },
};
