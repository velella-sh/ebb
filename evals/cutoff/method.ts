import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { RegistryV2Rule } from "../../src/registry.js";
import { isIsoDate } from "../../src/registry.js";
import { keyFromRules, type QuestionSet, validateQuestionSet } from "./questions.js";

export interface CutoffMethod {
  id: string;
  questionRules: { monthly: string; control: string };
  promptSha256: string;
  temperature: number;
  maxOutputTokens: number;
  monthlySpendCapUsd?: number | null;
  scorerVersion: string;
  scorerSha256: string;
  controlSha256: string;
}

export const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export async function readMethod(root = "evals/cutoff") {
  const method = JSON.parse(await readFile(`${root}/method.json`, "utf8")) as CutoffMethod;
  if (!/^ebb-cutoff-monthly-v[1-9]\d*$/u.test(method.id) || method.temperature !== 0 ||
      !Number.isSafeInteger(method.maxOutputTokens) || method.maxOutputTokens < 1 ||
      !method.questionRules.monthly || !method.questionRules.control || !method.scorerVersion) {
    throw new Error("Invalid cutoff method.");
  }
  for (const [file, digest] of [
    ["questions.json", method.controlSha256], ["context.ts", method.promptSha256], ["score.ts", method.scorerSha256],
  ] as const) {
    if (sha256(await readFile(`${root}/${file}`)) !== digest) {
      throw new Error(`Cutoff method ${method.id} no longer matches ${file}.`);
    }
  }
  return method;
}

export const methodSha256 = (method: CutoffMethod) => sha256(JSON.stringify(method));

export function verifyRecordedMethod(method: CutoffMethod, run: {
  methodId?: string;
  methodSha256?: string;
  settings: { temperature: number; maxOutputTokens: number };
}) {
  if (run.methodId !== method.id || run.methodSha256 !== methodSha256(method) ||
      run.settings.temperature !== method.temperature || run.settings.maxOutputTokens !== method.maxOutputTokens) {
    throw new Error(`Recording does not match cutoff method ${method.id}.`);
  }
}

export function monthQuestions(
  control: QuestionSet,
  rules: readonly RegistryV2Rule[],
  release: { version: string; sha256: string; createdAt: string },
  asOf: string,
): QuestionSet {
  const published = release.createdAt.slice(0, 10);
  if (!isIsoDate(asOf) || !asOf.endsWith("-01") || !isIsoDate(published) || published > asOf) {
    throw new Error("Use the first UTC day of the month and a signed data release available by that day.");
  }
  const set = keyFromRules(
    { ...control, evidence: {}, asOf, dataVersion: release.version, sha256: release.sha256 },
    rules,
    { skipUnsupportedQuestions: true },
  );
  validateQuestionSet(set);
  return set;
}
