import { createHash } from "node:crypto";
import { isIsoDate } from "../../src/registry.js";
import { type Arm, renderPrompt } from "./context.js";
import type { QuestionSet } from "./questions.js";
import { type FixtureAnswer, replayFixture, scoreAnswer } from "./score.js";

export const arms = ["baseline", "with-ebb"] as const;
export const recordedSchema = "ebb.cutoff.recorded.v1";

export interface RecordedAnswer {
  questionId: string;
  arm: Arm;
  prompt: string;
  raw: string;
}

export interface RecordedRun {
  schemaVersion: typeof recordedSchema;
  origin: "provider-api";
  questionSetSha256: string;
  methodId?: string;
  methodSha256?: string;
  provider: string;
  model: string;
  date: string;
  cutoff: string;
  cutoffSource: string;
  settings: { temperature: number; maxOutputTokens: number };
  answers: RecordedAnswer[];
}

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
export const questionSetSha256 = (set: QuestionSet) => digest(JSON.stringify(set));
const modelName = /^[a-z0-9][a-z0-9.-]{0,62}$/iu;
const sourceUrl = /^https:\/\/[a-z\d.-]+(?::\d+)?(?:\/[a-z\d._~/%?-]*)?$/iu;

function scorePairs(set: QuestionSet, answers: ReadonlyArray<Pick<RecordedAnswer, "questionId" | "arm" | "raw">>) {
  if (set.questions.some(({ ecosystem }) => !/^[a-z0-9-]+$/u.test(ecosystem))) {
    throw new Error("Expected canonical ecosystem identifiers in the question set.");
  }
  const pairs = new Map(answers.map((answer) => [`${answer.questionId}/${answer.arm}`, answer]));
  if (pairs.size !== answers.length || pairs.size !== set.questions.length * arms.length) {
    throw new Error("Expected one answer for every question and arm, without duplicates.");
  }
  return set.questions.flatMap((question) =>
    arms.map((arm) => {
      const answer = pairs.get(`${question.id}/${arm}`);
      if (!answer || typeof answer.raw !== "string") {
        throw new Error(`Missing or invalid answer for ${question.id}/${arm}.`);
      }
      return { ...answer, ecosystem: question.ecosystem, score: scoreAnswer(question, answer.raw) };
    }),
  );
}

export type ScoredAnswer = ReturnType<typeof scorePairs>[number];

export function scoreRecorded(set: QuestionSet, run: RecordedRun) {
  if (
    run?.origin !== "provider-api" ||
    run.schemaVersion !== recordedSchema ||
    run.questionSetSha256 !== questionSetSha256(set) ||
    typeof run.model !== "string" ||
    !modelName.test(run.model) ||
    typeof run.provider !== "string" ||
    !modelName.test(run.provider) ||
    !isIsoDate(run.date) ||
    run.date < set.asOf ||
    typeof run.cutoff !== "string" ||
    !isIsoDate(run.cutoff.length === 7 ? `${run.cutoff}-01` : run.cutoff) ||
    run.date < (run.cutoff.length === 7 ? `${run.cutoff}-01` : run.cutoff) ||
    typeof run.cutoffSource !== "string" ||
    !sourceUrl.test(run.cutoffSource) ||
    !run.settings ||
    !Number.isFinite(run.settings.temperature) ||
    run.settings.temperature < 0 ||
    !Number.isSafeInteger(run.settings.maxOutputTokens) ||
    run.settings.maxOutputTokens < 1 ||
    !Array.isArray(run.answers) ||
    run.answers.some((answer) => !answer || !arms.includes(answer.arm) || typeof answer.prompt !== "string")
  ) {
    throw new Error("Invalid provider recording metadata or question-set digest.");
  }
  const prompts = new Map(
    set.questions.flatMap((question) =>
      arms.map((arm) => [`${question.id}/${arm}`, renderPrompt(set, question, arm)] as const),
    ),
  );
  for (const { questionId, arm, prompt } of run.answers) {
    if (prompts.get(`${questionId}/${arm}`) !== prompt) {
      throw new Error(`Recorded prompt does not match ${questionId}/${arm}.`);
    }
  }
  return scorePairs(set, run.answers);
}

export function scorePreview(set: QuestionSet, fixture: { origin: string; answers: FixtureAnswer[] }) {
  if (fixture?.origin !== "synthetic-fixture" || !Array.isArray(fixture.answers) || !fixture.answers.length) {
    throw new Error("Expected a labelled synthetic fixture for preview.");
  }
  if (replayFixture(set, fixture.answers).disagreements) {
    throw new Error("Synthetic scorer replay disagrees with fixture labels.");
  }
  const ids = new Set(fixture.answers.map(({ questionId }) => questionId));
  return scorePairs({ ...set, questions: set.questions.filter(({ id }) => ids.has(id)) }, fixture.answers);
}

export function auditSample(
  models: ReadonlyArray<{ provider: string; model: string; rows: ScoredAnswer[] }>,
  seed: string,
) {
  const ranked = models.flatMap(({ provider, model, rows }) =>
    rows.map(({ questionId, arm, raw, score }) => {
      const id = `${provider}/${model}/${questionId}/${arm}`;
      return { rank: digest(`${seed}\0${id}`), id, questionId, arm, raw, score };
    }),
  );
  ranked.sort((left, right) => (left.rank < right.rank ? -1 : Number(left.rank > right.rank)));
  return {
    seed,
    total: ranked.length,
    rows: ranked.slice(0, 20).map(({ rank: _rank, ...row }) => row),
  };
}
