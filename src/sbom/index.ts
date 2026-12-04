import { EbbError } from "../errors.js";
import { enrichCycloneDx } from "./cyclonedx.js";
import { type JsonRecord, type SbomSummary, isRecord } from "./model.js";
import { enrichSpdx } from "./spdx.js";

export type SbomFormat = "cyclonedx" | "spdx";

export function enrichSbom(
  input: unknown,
  format?: SbomFormat,
  now = new Date(),
): { document: JsonRecord; summary: SbomSummary } {
  if (!isRecord(input)) throw new EbbError("data-unavailable", "Expected a JSON SBOM object.");
  const document = structuredClone(input);
  const summary: SbomSummary = { checked: 0, enriched: 0, notIdentified: [] };
  const cyclonedx = document.bomFormat === "CycloneDX" && ["1.5", "1.6", "1.7"].includes(String(document.specVersion));
  const spdx2 = document.spdxVersion === "SPDX-2.3";
  const context = document["@context"];
  const spdx3Version = Array.isArray(document["@graph"])
    ? (Array.isArray(context) ? context : [context])
        .map((value) =>
          typeof value === "string"
            ? /^https:\/\/spdx\.org\/rdf\/(3\.0\.[01])\/spdx-context\.jsonld$/u.exec(value)?.[1]
            : undefined,
        )
        .find((version) => version !== undefined)
    : undefined;

  if (cyclonedx && format !== "spdx") enrichCycloneDx(document, summary);
  else if ((spdx2 || spdx3Version) && format !== "cyclonedx")
    enrichSpdx(document, summary, now.toISOString().replace(/\.\d{3}Z$/u, "Z"), spdx3Version);
  else
    throw new EbbError(
      "data-unavailable",
      "Expected CycloneDX 1.5–1.7 JSON, SPDX 2.3 JSON, or SPDX 3.0 JSON-LD matching --format.",
    );
  return { document, summary };
}
