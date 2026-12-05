import { renderPrompt } from "./context.js";
import type { QuestionSet } from "./questions.js";
import { arms, type RecordedRun, questionSetSha256, recordedSchema } from "./recorded.js";

export const anthropicAttempts = 2;

interface AnthropicOptions {
  apiKey: string;
  model: string;
  cutoff: string;
  cutoffSource: string;
  date: string;
  settings: RecordedRun["settings"];
  fetch?: typeof fetch;
}

interface Message {
  model?: string;
  content?: { type: string; text?: string }[];
  stop_reason?: string;
}

export async function recordAnthropic(set: QuestionSet, options: AnthropicOptions): Promise<RecordedRun> {
  const { apiKey, model, cutoff, cutoffSource, date, settings } = options;
  if (!apiKey) throw new Error("Set ANTHROPIC_API_KEY in the environment.");
  const send = options.fetch ?? fetch;
  const answers: RecordedRun["answers"] = [];

  for (const question of set.questions) {
    for (const arm of arms) {
      const prompt = renderPrompt(set, question, arm);
      const request = () =>
        send("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: prompt }],
            temperature: settings.temperature,
            max_tokens: settings.maxOutputTokens,
          }),
        });
      // Retry one rejected transport request. A completed response is recorded as received.
      const response = await request().catch(request);
      if (!response.ok) {
        throw new Error(`Anthropic request failed for ${question.id}/${arm} with HTTP ${response.status}.`);
      }
      const body = (await response.json()) as Message;
      if (body.model !== model || !Array.isArray(body.content)) {
        throw new Error(`Invalid Anthropic response for ${question.id}/${arm} from ${body.model}.`);
      }
      const raw = body.content
        .flatMap((block) => (block.type === "text" && typeof block.text === "string" ? [block.text] : []))
        .join("");
      if (!raw && body.stop_reason !== "refusal") {
        throw new Error(`Anthropic response missing for ${question.id}/${arm}.`);
      }
      answers.push({ questionId: question.id, arm, prompt, raw: raw || "REFUSAL" });
    }
  }

  return {
    schemaVersion: recordedSchema,
    origin: "provider-api",
    questionSetSha256: questionSetSha256(set),
    provider: "anthropic",
    model,
    date,
    cutoff,
    cutoffSource,
    settings,
    answers,
  };
}
