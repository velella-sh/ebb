import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { readMethod } from "./method.js";
import { estimateMonthlyCost, readSnapshots, recordMonth } from "./monthly-record.js";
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
      monthly: { type: "boolean" },
      estimate: { type: "boolean" },
    },
  });
  if (values.monthly) {
    if (values.model !== openAiModel || values.limit || (!values.estimate && !values.out)) {
      throw new Error("Supply monthly questions and --out for all snapshots, or use --estimate.");
    }
    const [method, monthly, control, models] = await Promise.all([
      readMethod(), readQuestions(values.questions), readQuestions("evals/cutoff/questions.json"), readSnapshots(),
    ]);
    if (!monthly.asOf.endsWith("-01")) throw new Error("Monthly questions must use the first UTC day.");
    const sets = { monthly, control };
    if (values.estimate) {
      console.log(JSON.stringify({ estimateUsd: estimateMonthlyCost(method, Object.values(sets), models),
        capUsd: method.monthlySpendCapUsd ?? null }));
      return;
    }
    const out = resolve(values.out!);
    const runs = await recordMonth(method, sets, models, {
      out,
      date: new Date().toISOString().slice(0, 10),
      keys: { openai: process.env.OPENAI_API_KEY ?? "", anthropic: process.env.ANTHROPIC_API_KEY ?? "" },
    });
    const monthlyFile = join(out, "cutoff-questions-monthly.json");
    const controlFile = join(out, "cutoff-questions-control.json");
    await Promise.all([
      copyFile(values.questions, monthlyFile),
      copyFile("evals/cutoff/questions.json", controlFile),
      copyFile("evals/cutoff/method.json", join(out, "cutoff-method.json")),
      copyFile("evals/cutoff/models.json", join(out, "cutoff-models.json")),
    ]);
    console.log(JSON.stringify({
      monthly: { questions: monthlyFile, recordings: runs.monthly },
      control: { questions: controlFile, recordings: runs.control },
    }));
    return;
  }
  if (values.estimate) throw new Error("--estimate requires --monthly.");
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
