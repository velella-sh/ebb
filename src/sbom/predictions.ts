import { PurlError } from "../purl.js";
import { type EolPrediction, predictEol } from "../predict.js";
import { VersError } from "../vers.js";
import type { SbomRelease } from "./model.js";

/**
 * The prediction to store for a component: the estimate, `null` when none applies, or
 * `undefined` when the caller did not ask for predictions.
 */
export type PredictionWrite = EolPrediction | null | undefined;

export function predictionFor(
  identity: SbomRelease | undefined,
  customData: boolean,
  enabled: boolean | undefined,
): PredictionWrite {
  if (!enabled) return undefined;
  if (!identity || customData) return null;
  try {
    return predictEol(identity.canonical, identity.release);
  } catch (err) {
    if (err instanceof PurlError || err instanceof VersError) return null;
    throw err;
  }
}

export {
  isPredictionStatement,
  predictionFromProperty,
  predictionFromStatement,
  predictionProfile,
  predictionStatement,
} from "./document.js";
