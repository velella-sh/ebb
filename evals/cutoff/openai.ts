import { type Arm, renderPrompt } from "./context.js";
import type { QuestionSet } from "./questions.js";
import {
  arms,
  type RecordedAnswer,
  type RecordedRun,
  questionSetSha256,
  recordedSchema,
} from "./recorded.js";

export const openAiModel = "gpt-4.1-mini-2025-04-14";
export const openAiCutoff = {
  cutoff: "2024-06",
  cutoffSource: "https://developers.openai.com/api/docs/models/gpt-4.1-mini",
};
export const openAiSettings = { temperature: 0, maxOutputTokens: 32 };
const endpoint = "https://api.openai.com/v1/chat/completions";

export interface OpenAiOptions {
  apiKey: string;
  model?: string;
  date: string;
  fetch?: typeof fetch;
  onAnswer?: (answer: RecordedAnswer, done: number, total: number) => void;
}

interface ChatReply {
  model?: string;
  choices?: {
    message?: { content?: string | null; refusal?: string | null };
  }[];
}

/**
 * Sends each prompt as one independent user message: no system message, no tools, fixed settings, no retries.
 * Any transport or API error aborts the run, because a partial recording cannot be scored.
 */
export async function recordOpenAi(
  set: QuestionSet,
  options: OpenAiOptions,
): Promise<RecordedRun> {
  const { apiKey, date, onAnswer } = options;
  const model = options.model ?? openAiModel;
  const send = options.fetch ?? fetch;
  if (!apiKey) throw new Error("Set OPENAI_API_KEY in the environment.");
  const jobs = set.questions.flatMap((question) =>
    arms.map((arm: Arm) => ({
      questionId: question.id,
      arm,
      prompt: renderPrompt(set, question, arm),
    })),
  );
  const answers: RecordedAnswer[] = [];
  for (const job of jobs) {
    const response = await send(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: job.prompt }],
        temperature: openAiSettings.temperature,
        max_completion_tokens: openAiSettings.maxOutputTokens,
      }),
    });
    if (!response.ok) {
      throw new Error(
        `OpenAI request failed for ${job.questionId}/${job.arm} with HTTP ${response.status}.`,
      );
    }
    const body = (await response.json()) as ChatReply;
    if (body.model && !body.model.startsWith(model)) {
      throw new Error(
        `Provider answered with ${body.model}, expected ${model}.`,
      );
    }
    const message = body.choices?.[0]?.message;
    const answer = { ...job, raw: message?.content ?? message?.refusal ?? "" };
    answers.push(answer);
    onAnswer?.(answer, answers.length, jobs.length);
  }
  return {
    schemaVersion: recordedSchema,
    origin: "provider-api",
    questionSetSha256: questionSetSha256(set),
    provider: "openai",
    model,
    date,
    ...openAiCutoff,
    settings: { ...openAiSettings },
    answers,
  };
}
