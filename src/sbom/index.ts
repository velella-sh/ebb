import { EbbError } from "../errors.js";
import { enrichCycloneDx } from "./cyclonedx.js";
import { detectSbom } from "./detect.js";
import { type JsonRecord, type SbomLifecycle, type SbomSummary, isRecord } from "./model.js";
import { enrichSpdx } from "./spdx.js";

export type SbomFormat = "cyclonedx" | "spdx";

export interface EnrichSbomOptions {
  /** Use a caller-owned, offline Ebb instance, for example one built from a verified data pin. */
  ebb?: SbomLifecycle;
  /**
   * Also write each component's lifecycle prediction (see the `ebb:lifecycle:prediction` fields of the SBOM profile).
   * Predictions come from the packaged prediction table, so a caller-owned `ebb` instance receives none.
   * Without this option, existing prediction fields in the document are left untouched.
   */
  predictions?: boolean;
}

export function enrichSbom(
  input: unknown,
  format?: SbomFormat,
  now = new Date(),
  options: EnrichSbomOptions = {},
): { document: JsonRecord; summary: SbomSummary } {
  if (!isRecord(input)) throw new EbbError("data-unavailable", "Expected a JSON SBOM object.");
  const document = structuredClone(input);
  const summary: SbomSummary = { checked: 0, enriched: 0, notIdentified: [] };
  const detected = detectSbom(document);

  // CycloneDX 1.2 is read only: its components cannot carry `properties`.
  if (detected?.family === "cyclonedx" && detected.specVersion !== "1.2" && format !== "spdx")
    enrichCycloneDx(document, summary, options);
  else if ((detected?.family === "spdx2" || detected?.family === "spdx3") && format !== "cyclonedx")
    enrichSpdx(
      document,
      summary,
      now.toISOString().replace(/\.\d{3}Z$/u, "Z"),
      detected.family === "spdx3" ? detected.specVersion : undefined,
      options,
    );
  else
    throw new EbbError(
      "data-unavailable",
      "Expected CycloneDX 1.3–1.7 JSON, SPDX 2.3 JSON, or SPDX 3.0 JSON-LD matching --format.",
    );
  return { document, summary };
}

export { detectSbom, type DetectedSbom, type SbomFamily } from "./detect.js";
export { type SbomComponent, type SbomReadResult, type ReadSbomOptions, readSbom } from "./read.js";
export { type CheckedSbomComponent, type CheckSbomOptions, type SbomCheckResult, checkSbom } from "./check.js";
