import assert from "node:assert/strict";
import { test } from "node:test";
import { openAiModel, recordOpenAi } from "../../evals/cutoff/openai.js";
import { readQuestions } from "../../evals/cutoff/questions.js";
import { scoreRecorded } from "../../evals/cutoff/recorded.js";

const source = await readQuestions("evals/cutoff/questions.json");
const set = { ...source, questions: source.questions.slice(0, 3) };

test("records one independent, tool-free request per question and arm", async () => {
  const bodies: Record<string, unknown>[] = [];
  const fake = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({
      model: `${openAiModel}`,
      choices: [{ message: { content: "PASS" } }],
    });
  }) as unknown as typeof fetch;
  const run = await recordOpenAi(set, {
    apiKey: "k",
    date: "2026-12-04",
    fetch: fake,
  });
  assert.equal(bodies.length, 6);
  for (const body of bodies) {
    assert.deepEqual(Object.keys(body).sort(), ["max_completion_tokens", "messages", "model", "temperature"]);
    assert.equal((body.messages as { role: string }[]).length, 1);
    assert.equal((body.messages as { role: string }[])[0]!.role, "user");
  }
  assert.equal(scoreRecorded(set, run).length, 6);
});

test("aborts on an API error and requires a key", async () => {
  const failing = (async () => new Response("no", { status: 429 })) as unknown as typeof fetch;
  await assert.rejects(recordOpenAi(set, { apiKey: "k", date: "2026-12-04", fetch: failing }), /HTTP 429/u);
  await assert.rejects(recordOpenAi(set, { apiKey: "", date: "2026-12-04" }), /OPENAI_API_KEY/u);
});
