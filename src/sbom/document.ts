// Reading parsed SBOM documents. No Node.js imports, so a browser bundle can read an SBOM.
import { EbbError } from "../errors.js";
import type { EolPrediction } from "../predict.js";

export type JsonRecord = Record<string, unknown>;

export const profilePrefix = "ebb:lifecycle:";

export function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function records(value: unknown, name: string): JsonRecord[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(isRecord))
    throw new EbbError("data-unavailable", `Invalid SBOM ${name}: expected objects.`);
  return value;
}

export function spdxHasType(node: JsonRecord, type: string): boolean {
  return Array.isArray(node.type) ? node.type.includes(type) : node.type === type;
}

export function jsonLdRecords(value: unknown, key: string): JsonRecord[] {
  return isRecord(value) ? [value] : records(value, key);
}

/** The declared Package URL and version of an SPDX package, with the JSON path of each. */
export function spdxPackageIdentity(
  pkg: JsonRecord,
  spdx3: boolean,
): { purl: unknown; purlPath: (string | number)[]; version: unknown; versionPath: [string] } {
  let purl: unknown = pkg.software_packageUrl;
  let purlPath: (string | number)[] = ["software_packageUrl"];
  if (spdx3 && purl === undefined) {
    const identifiers = jsonLdRecords(pkg.externalIdentifier, "externalIdentifier");
    const index = identifiers.findIndex((id) => id.externalIdentifierType === "packageUrl");
    purl = identifiers[index]?.identifier;
    purlPath = ["externalIdentifier", ...(Array.isArray(pkg.externalIdentifier) ? [index] : []), "identifier"];
  } else if (!spdx3) {
    const refs = records(pkg.externalRefs, "externalRefs");
    const index = refs.findIndex((ref) => ref.referenceCategory === "PACKAGE-MANAGER" && ref.referenceType === "purl");
    purl = refs[index]?.referenceLocator;
    purlPath = ["externalRefs", index, "referenceLocator"];
  }
  return {
    purl,
    purlPath,
    version: spdx3 ? pkg.software_packageVersion : pkg.versionInfo,
    versionPath: [spdx3 ? "software_packageVersion" : "versionInfo"],
  };
}

/** Name of the CycloneDX property and the `profile` member of the SPDX statements that carry a prediction. */
export const predictionProfile = `${profilePrefix}prediction`;

/** The JSON text of an SPDX annotation comment or statement carrying `prediction`. */
export function predictionStatement(prediction: EolPrediction): string {
  return JSON.stringify({ profile: predictionProfile, prediction });
}

export function isPredictionStatement(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(`{"profile":"${predictionProfile}",`);
}

function isPrediction(value: unknown): value is EolPrediction {
  if (!isRecord(value) || !isRecord(value.predictedEnd)) return false;
  const end = value.predictedEnd;
  return (
    typeof value.purl === "string" &&
    typeof value.line === "string" &&
    typeof value.lineVers === "string" &&
    typeof end.date === "string" &&
    typeof end.low === "string" &&
    typeof end.high === "string" &&
    typeof value.modelVersion === "string" &&
    typeof value.dataVersion === "string" &&
    Array.isArray(value.evidence)
  );
}

function parse(text: unknown): EolPrediction | undefined {
  if (typeof text !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return isPrediction(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Read a prediction from a CycloneDX `ebb:lifecycle:prediction` property value. */
export function predictionFromProperty(value: unknown): EolPrediction | undefined {
  return parse(value);
}

/** Read a prediction from an SPDX annotation comment or statement. */
export function predictionFromStatement(value: unknown): EolPrediction | undefined {
  if (!isPredictionStatement(value)) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) && isPrediction(parsed.prediction) ? parsed.prediction : undefined;
  } catch {
    return undefined;
  }
}
