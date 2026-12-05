import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isIsoDate } from "../../src/registry.js";
import { NUGET_CANDIDATES, NUGET_LEGACY_CANDIDATES } from "./dotnet-candidates.js";
import {
  alternateVers,
  deprecatedRanges,
  NUGET_PACKAGE_ID,
  nugetVersions,
  registrationUrl,
} from "./nuget-deprecation.js";
import type { DraftRule, Importer, ImporterContext } from "./types.js";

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
): Importer {
  return {
    id: "dotnet-2",
    ecosystem: "dotnet",
    description: "NuGet registration deprecations for affected version ranges, with publisher reasons and successors",
    sources: [
      { title: "NuGet registration API", url: "https://learn.microsoft.com/nuget/api/registration-base-url-resource" },
    ],

    async import(context) {
      const rules: DraftRule[] = [];
      const notes = [...notesOnSelection];
      const ids = [...new Map([...selection, ...seeds].map((id) => [id.toLowerCase(), id])).values()];
      const slowContext: ImporterContext =
        ids.length > 100
          ? {
              now: context.now,
              async fetchText(url, options) {
                // Bulk scans stop on failed requests and cap every registration page at four requests per second.
                await sleep(250);
                return context.fetchText(url, options);
              },
            }
          : context;
      for (const id of ids) {
        const versions = await nugetVersions(slowContext, id);
        const stable = versions.filter((entry) => entry.stable);
        const ranges = deprecatedRanges(versions);
        if (!ranges.length) {
          if (!selection.length) notes.push(`${id}: no listed stable release has a qualifying deprecation range.`);
          continue;
        }
        for (const range of ranges) {
          const alternate = range.alternatePackage;
          const successorVers = alternate?.range === undefined ? undefined : alternateVers(alternate.range);
          const successor =
            alternate &&
            NUGET_PACKAGE_ID.test(alternate.id) &&
            alternate.id.toLowerCase() !== id.toLowerCase() &&
            (alternate.range === undefined || successorVers !== undefined)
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
              "The publisher's NuGet registration establishes the affected versions. The draft awaits maintainer and archive review.",
            ...(successor
              ? {
                  replacement: successor,
                  replacements: [
                    {
                      purl: `pkg:nuget/${successor}`,
                      name: successor,
                      kind: "successor",
                      ...(successorVers ? { vers: successorVers } : {}),
                    },
                  ],
                }
              : {}),
            ...(deadline ? { deadline } : {}),
            sources: [
              { title: `${id} on NuGet (deprecation metadata)`, url: `https://www.nuget.org/packages/${id}` },
              { title: `${id} NuGet registration`, url: registrationUrl(id) },
            ],
          });
        }
      }
      return { rules, notes };
    },
  };
}

export const nugetDeprecationImporter = nugetDeprecationImporterFor([]);
