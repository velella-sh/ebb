import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { anthropicAttempts, recordAnthropic } from "./anthropic.js";
import { renderPrompt } from "./context.js";
import { type CutoffMethod, methodSha256, verifyRecordedMethod } from "./method.js";
import { recordOpenAi } from "./openai.js";
import type { QuestionSet } from "./questions.js";
import { arms, scoreRecorded } from "./recorded.js";

interface Snapshot {
  provider: "openai" | "anthropic";
  model: string;
  cutoff: string;
  cutoffSource: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

export async function readSnapshots() {
  const models = JSON.parse(await readFile("evals/cutoff/models.json", "utf8")) as Snapshot[];
  if (
    models.length < 4 ||
    new Set(models.map(({ model }) => model)).size !== models.length ||
    new Set(models.map(({ provider }) => provider)).size !== 2 ||
    models.some(
      ({ provider, model, inputUsdPerMillion, outputUsdPerMillion }) =>
        (provider === "openai"
          ? !/-\d{4}-\d{2}-\d{2}$/u.test(model)
          : provider !== "anthropic" || !/^claude-(haiku-4-5-\d{8}|sonnet-4-6)$/u.test(model)) ||
        !(Number.isFinite(inputUsdPerMillion) && inputUsdPerMillion > 0) ||
        !(Number.isFinite(outputUsdPerMillion) && outputUsdPerMillion > 0),
    )
  ) {
    throw new Error("Expected four or more distinct, priced model snapshots from OpenAI and Anthropic.");
  }
  return models;
}

export function estimateMonthlyCost(method: CutoffMethod, sets: readonly QuestionSet[], models: readonly Snapshot[]) {
  // Estimate one input token per UTF-8 byte plus message framing. Include the allowed Anthropic retry.
  const input = sets.flatMap((set) =>
    set.questions.flatMap((question) => arms.map((arm) => Buffer.byteLength(renderPrompt(set, question, arm)) + 256)),
  );
  const inputTokens = input.reduce((sum, count) => sum + count, 0);
  const outputTokens = input.length * method.maxOutputTokens;
  return models.reduce(
    (sum, model) =>
      sum +
      ((model.provider === "anthropic" ? anthropicAttempts : 1) *
        (inputTokens * model.inputUsdPerMillion + outputTokens * model.outputUsdPerMillion)) /
        1_000_000,
    0,
  );
}

type Sets = Record<"monthly" | "control", QuestionSet>;

export async function recordMonth(
  method: CutoffMethod,
  sets: Sets,
  models: readonly Snapshot[],
  options: { out: string; date: string; keys: Record<Snapshot["provider"], string>; fetch?: typeof fetch },
) {
  const estimate = estimateMonthlyCost(method, Object.values(sets), models);
  const cap = method.monthlySpendCapUsd;
  if (typeof cap !== "number" || !Number.isFinite(cap) || cap <= 0 || estimate > cap) {
    throw new Error(
      `Monthly cutoff cost estimate $${estimate.toFixed(3)} exceeds the approved cap or no cap is approved.`,
    );
  }
  if (!options.keys.openai || !options.keys.anthropic) throw new Error("Both cutoff provider keys are required.");
  const runs = { monthly: [] as string[], control: [] as string[] };
  const settings = { temperature: method.temperature, maxOutputTokens: method.maxOutputTokens };
  await mkdir(options.out, { recursive: false });
  for (const kind of ["monthly", "control"] as const) {
    const set = sets[kind];
    for (const snapshot of models) {
      const shared = {
        apiKey: options.keys[snapshot.provider],
        date: options.date,
        settings,
        fetch: options.fetch ?? fetch,
      };
      const recorded =
        snapshot.provider === "openai"
          ? await recordOpenAi(set, { ...shared, model: snapshot.model, snapshot })
          : await recordAnthropic(set, { ...snapshot, ...shared });
      const run = { ...recorded, methodId: method.id, methodSha256: methodSha256(method) };
      verifyRecordedMethod(method, run);
      scoreRecorded(set, run);
      const file = join(options.out, `cutoff-raw-${kind}-${snapshot.model}.json`);
      await writeFile(file, `${JSON.stringify(run, null, 2)}\n`, { flag: "wx" });
      runs[kind].push(file);
    }
  }
  return runs;
}
