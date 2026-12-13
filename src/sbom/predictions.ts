import { PurlError } from "../purl.js";
import { type EolPrediction, predictEol } from "../predict.js";
import { VersError } from "../vers.js";
import { type JsonRecord, isRecord, profilePrefix, releaseOf } from "./model.js";

/** Name of the CycloneDX property and the `profile` member of the SPDX statements that carry a prediction. */
export const predictionProfile = `${profilePrefix}prediction`;

/**
 * The prediction to store for a component: the estimate, `null` when none applies, or
 * `undefined` when the caller did not ask for predictions.
 */
export type PredictionWrite = EolPrediction | null | undefined;

export function predictionFor(
  purl: unknown,
  version: unknown,
  customData: boolean,
  enabled: boolean | undefined,
): PredictionWrite {
  if (!enabled) return undefined;
  const identity = releaseOf(purl, version);
  if (!identity || customData) return null;
  try {
    return predictEol(identity.canonical, identity.release);
  } catch (err) {
    if (err instanceof PurlError || err instanceof VersError) return null;
    throw err;
  }
}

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

export type { JsonRecord };
