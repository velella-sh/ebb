import { type JsonRecord, spdxHasType } from "./document.js";

/** The JSON SBOM families Ebb can read. */
export type SbomFamily = "cyclonedx" | "spdx2" | "spdx3";

export interface DetectedSbom {
  readonly family: SbomFamily;
  /** CycloneDX `specVersion`, `SPDX-2.3`, or the SPDX 3 context version. */
  readonly specVersion: string;
}

const cycloneDxVersions = ["1.2", "1.3", "1.4", "1.5", "1.6", "1.7"];

/** Identify a parsed JSON SBOM, or return `undefined` when it is not CycloneDX 1.2–1.7, SPDX 2.3 or SPDX 3.0. */
export function detectSbom(document: JsonRecord): DetectedSbom | undefined {
  if (document.bomFormat === "CycloneDX" && cycloneDxVersions.includes(String(document.specVersion))) {
    return { family: "cyclonedx", specVersion: String(document.specVersion) };
  }
  if (document.spdxVersion === "SPDX-2.3") return { family: "spdx2", specVersion: "SPDX-2.3" };
  const context = document["@context"];
  if (
    Array.isArray(document["@graph"]) ||
    (document["@graph"] === undefined && spdxHasType(document, "software_Package"))
  ) {
    const version = (Array.isArray(context) ? context : [context])
      .map((value) =>
        typeof value === "string"
          ? /^https:\/\/spdx\.org\/rdf\/(3\.0\.[01])\/spdx-context\.jsonld$/u.exec(value)?.[1]
          : undefined,
      )
      .find((candidate) => candidate !== undefined);
    if (version) return { family: "spdx3", specVersion: version };
  }
  return undefined;
}
