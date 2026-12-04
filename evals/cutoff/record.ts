import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { readQuestions } from "./questions.js";
import { openAiModel, recordOpenAi } from "./openai.js";
import { scoreRecorded } from "./recorded.js";

async function main(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      questions: { type: "string", default: "evals/cutoff/questions.json" },
      model: { type: "string", default: openAiModel },
      out: { type: "string" },
      limit: { type: "string" },
    },
  });
  const full = await readQuestions(values.questions);
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw new Error("--limit must be a positive integer.");
  if (limit === undefined && !values.out)
    throw new Error("A full run needs --out <file>.");
  const set =
    limit === undefined
      ? full
      : { ...full, questions: full.questions.slice(0, limit) };
  const run = await recordOpenAi(set, {
    apiKey: process.env.OPENAI_API_KEY ?? "",
    model: values.model,
    date: new Date().toISOString().slice(0, 10),
    onAnswer: ({ questionId, arm, raw }, done, total) =>
      console.error(
        `${done}/${total} ${questionId}/${arm}: ${JSON.stringify(raw)}`,
      ),
  });
  if (limit !== undefined) {
    console.error("Smoke run only: nothing was written.");
    return;
  }
  scoreRecorded(set, run);
  await mkdir(dirname(values.out!), { recursive: true });
  await writeFile(values.out!, `${JSON.stringify(run, null, 2)}\n`, {
    flag: "wx",
  });
  console.error(`Wrote ${run.answers.length} answers to ${values.out}.`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
