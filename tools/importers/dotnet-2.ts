import { isoDate } from "./canonical.js";
import { createHash } from "node:crypto";
import { isIsoDate } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { NUGET_CANDIDATES, NUGET_LEGACY_CANDIDATES } from "./dotnet-candidates.js";
import {
  alternateVers,
  deprecatedRanges,
  NUGET_PACKAGE_ID,
  registrationUrl,
  scanNugetRegistrations,
  type nugetVersions,
} from "./nuget-deprecation.js";
import type { DraftRule, Importer } from "./types.js";

export { registrationUrl } from "./nuget-deprecation.js";

/** "obsolete as of 3/31/2023" (the Azure SDK wording) as an ISO date, when the message has it. */
export function obsoleteDate(message: string): string | undefined {
  const match = /\bobsolete as of (\d{1,2})\/(\d{1,2})\/(\d{4})\b/i.exec(message);
  if (!match) return undefined;
  const date = `${match[3]}-${match[1]!.padStart(2, "0")}-${match[2]!.padStart(2, "0")}`;
  return isIsoDate(date) ? date : undefined;
}

// Preserve existing rule IDs for legacy candidates. Encode other IDs without PURL punctuation collisions.
function idSlug(id: string): string {
  const name = id.toLowerCase();
  if (NUGET_LEGACY_CANDIDATES.includes(id)) return name.replace(/[^a-z0-9]+/gu, "-");
  if (/^[a-z0-9]+$/u.test(name)) return name;
  const slug = name.replace(/[^a-z0-9]+/gu, "-").replace(/-$/u, "");
  const key = createHash("sha256").update(name).digest("hex").slice(0, 12);
  return `${slug}.${key}`;
}

export function nugetDeprecationImporterFor(
  selection: readonly string[],
  notesOnSelection: readonly string[] = [],
  seeds = NUGET_CANDIDATES,
  allowDeleted = false,
): Importer {
  return {
    id: "dotnet-2",
    ecosystem: "dotnet",
    description: "NuGet registration deprecations for affected version ranges, with publisher reasons and successors",
    sources: [
      { title: "NuGet registration API", url: "https://learn.microsoft.com/nuget/api/registration-base-url-resource" },
    ],

    async import(context) {
      const ids = [...new Map([...selection, ...seeds].map((id) => [id.toLowerCase(), id])).values()];
      const seen = new Set<string>();
      const project = (id: string, versions: Awaited<ReturnType<typeof nugetVersions>>) => {
        const rules: DraftRule[] = [];
        const notes: string[] = [];
        if (versions.length) seen.add(id);
        const stable = versions.filter((entry) => entry.stable);
        const ranges = deprecatedRanges(versions);
        if (!ranges.length) {
          if (!selection.length) notes.push(`${id}: no listed stable release has a qualifying deprecation range.`);
          return { rules, notes };
        }
        const sourceByVersion = new Map(versions.map(({ version, source }) => [version, source]));
        const index = registrationUrl(id);
        for (const range of ranges) {
          const alternate = range.alternatePackage;
          const successorVers = alternate?.range === undefined ? undefined : alternateVers(alternate.range);
          const samePackage = alternate?.id.toLowerCase() === id.toLowerCase();
          const successor =
            alternate &&
            NUGET_PACKAGE_ID.test(alternate.id) &&
            (alternate.range === undefined || successorVers !== undefined) &&
            (!samePackage ||
              (successorVers && range.versions.every((version) => !versContains(successorVers, version))))
              ? alternate.id
              : undefined;
          if (alternate && !successor)
            notes.push(`${id} ${range.vers}: the stated alternate package or version range requires review.`);
          const whole = ranges.length === 1 && range.versions.length === stable.length;
          const suffix = whole ? "" : `-${range.versions[0]!.toLowerCase().replace(/[^a-z0-9]+/gu, "-")}`;
          const deadline = range.message && obsoleteDate(range.message);
          rules.push({
            id: `dotnet.package.${idSlug(id)}.deprecated${suffix}`,
            ecosystem: "dotnet",
            purl: `pkg:nuget/${id}`,
            vers: range.vers,
            event: "deprecated",
            title: `${id} is deprecated on NuGet`,
            summary: `NuGet marks ${range.versions.length} listed stable version(s) of ${id} as deprecated (reasons: ${range.reasons.join(", ")}).${range.message ? ` The publisher's message: "${range.message}"` : ""}`,
            severity: "medium",
            confidence: "likely",
            confidenceNote:
              "NuGet's publisher registration verifies the affected versions. Confidence reflects automated source review.",
            ...(successor
              ? {
                  replacement: successor,
                  replacements: [
                    {
                      purl: `pkg:nuget/${successor}`,
                      name: successor,
                      kind: samePackage ? "upgrade" : "successor",
                      ...(successorVers ? { vers: successorVers } : {}),
                    },
                  ],
                }
              : {}),
            ...(deadline
              ? { deadline }
              : allowDeleted && {
                  noDeadline: {
                    reason: "vendor-gives-no-date",
                    source: sourceByVersion.get(range.versions[0]!)!,
                    checkedAt: isoDate(context.now),
                  },
                }),
            ...(allowDeleted &&
              !alternate && {
                noSuccessor: { reason: "vendor-names-none", source: sourceByVersion.get(range.versions[0]!)! },
              }),
            sources: [
              { title: `${id} on NuGet (deprecation metadata)`, url: `https://www.nuget.org/packages/${id}` },
              { title: `${id} NuGet registration`, url: index },
              ...[...new Set(range.versions.map((version) => sourceByVersion.get(version)!))]
                .filter((url) => url !== index)
                .map((url) => ({ title: `${id} NuGet registration page`, url })),
            ],
          });
        }
        return { rules, notes };
      };
      const packages = await scanNugetRegistrations(context, ids, project, allowDeleted);
      return {
        ...(allowDeleted && { observedPurls: ids.filter((id) => seen.has(id)).map((id) => "pkg:nuget/" + id) }),
        rules: packages.flatMap(({ rules }) => rules),
        notes: [...notesOnSelection, ...packages.flatMap(({ notes }) => notes)],
      };
    },
  };
}

export const nugetDeprecationImporter = nugetDeprecationImporterFor([]);
