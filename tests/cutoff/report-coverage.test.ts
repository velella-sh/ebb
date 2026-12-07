import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { renderPrompt } from "../../evals/cutoff/context.js";
import { methodSha256, readMethod } from "../../evals/cutoff/method.js";
import { readQuestions } from "../../evals/cutoff/questions.js";
import { type RecordedRun, arms, questionSetSha256, recordedSchema } from "../../evals/cutoff/recorded.js";
import { measureCutoffMonth, renderCutoffHistory } from "../../tools/cutoff-report.js";

const exec = promisify(execFile);
const release = "https://github.com/velella-sh/ebb/releases/tag/cutoff-2026-11-12";
const control = await readQuestions("evals/cutoff/questions.json");
const monthly = { ...control, asOf: "2026-11-01" };
const method = await readMethod();

function recording(set: typeof control, model = "fixture-primary"): RecordedRun {
  return {
    schemaVersion: recordedSchema,
    origin: "provider-api",
    questionSetSha256: questionSetSha256(set),
    provider: "test-provider",
    model,
    date: "2026-11-12",
    cutoff: "2025-07",
    cutoffSource: "https://example.test/model",
    settings: { temperature: 0, maxOutputTokens: 32 },
    methodId: method.id,
    methodSha256: methodSha256(method),
    answers: set.questions.flatMap((question) =>
      arms.map((arm) => ({
        questionId: question.id,
        arm,
        prompt: renderPrompt(set, question, arm),
        raw: " PICK A ",
      })),
    ),
  };
}

const staged = { asset: "cutoff-raw-fixture.json", sha256: "a".repeat(64) };
const entry = (set: typeof control, model?: string, overrides: object = {}) => ({
  ...staged,
  ...overrides,
  run: recording(set, model),
});

test("measureCutoffMonth validates the release URL, reference day, assets and model pairing", () => {
  const sets = {
    monthly: { questions: monthly, recordings: [entry(monthly)] },
    control: { questions: control, recordings: [entry(control)] },
  };
  assert.throws(() => measureCutoffMonth(method, sets, "https://example.com/release"), /cutoff release URL/);
  assert.throws(
    () => measureCutoffMonth(method, { ...sets, monthly: { ...sets.monthly, questions: control } }, release),
    /first UTC day/,
  );
  assert.throws(
    () =>
      measureCutoffMonth(
        method,
        {
          ...sets,
          monthly: { questions: monthly, recordings: [entry(monthly, undefined, { asset: "bad name.json" })] },
        },
        release,
      ),
    /Invalid cutoff recording asset/,
  );
  assert.throws(
    () =>
      measureCutoffMonth(
        method,
        { ...sets, monthly: { questions: monthly, recordings: [entry(monthly, undefined, { sha256: "xyz" })] } },
        release,
      ),
    /Invalid cutoff recording asset/,
  );
  assert.throws(
    () =>
      measureCutoffMonth(
        method,
        { ...sets, monthly: { questions: monthly, recordings: [entry(monthly), entry(monthly)] } },
        release,
      ),
    /Duplicate monthly recording/,
  );
  assert.throws(
    () =>
      measureCutoffMonth(
        method,
        { ...sets, control: { questions: control, recordings: [entry(control, "other-model")] } },
        release,
      ),
    /same models/,
  );
  assert.throws(
    () => measureCutoffMonth(method, { ...sets, monthly: { questions: monthly, recordings: [] } }, release),
    /same models/,
  );
  const month = measureCutoffMonth(method, sets, release);
  assert.equal(month.month, "2026-11");
  assert.equal(renderCutoffHistory([]), undefined);
  assert.throws(() => renderCutoffHistory([month, month]), /duplicate cutoff month/);
  assert.throws(() => renderCutoffHistory([{ ...month, month: "2026-13" }]), /Invalid or duplicate/);
  assert.throws(
    () =>
      renderCutoffHistory([month, { ...month, month: "2026-12", method: { ...month.method, sha256: "b".repeat(64) } }]),
    /changed without a new ID/,
  );
});

async function cli(...args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const result = await exec(process.execPath, ["dist/tools/cutoff-report.js", ...args]);
    return { ...result, code: 0 };
  } catch (error) {
    const { stdout, stderr, code } = error as { stdout: string; stderr: string; code: number };
    return { stdout, stderr, code };
  }
}

test("cutoff-report CLI rejects inconsistent arguments", async () => {
  const out = await mkdtemp(join(tmpdir(), "ebb-cutoff-args-"));
  try {
    assert.match((await cli("--monthly-input", "x.json")).stderr, /Supply --monthly-input/);
    assert.match((await cli("--out", out)).stderr, /Specify --out and either/);
    assert.match((await cli("--preview", "--recorded", "--out", out)).stderr, /Specify --out and either/);
    assert.match((await cli("--preview", "--out", out, "extra.json")).stderr, /only accepts the repository fixture/);
    assert.match((await cli("--recorded", "--out", out)).stderr, /raw recordings release URL/);
    const missing = await cli("--recorded", "--out", out, "--raw-url", release, join(out, "missing.json"));
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /ENOENT/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("cutoff-report CLI renders recorded and monthly reports from files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-cutoff-cli-"));
  try {
    const write = async (name: string, value: unknown) => {
      const path = join(dir, name);
      await writeFile(path, typeof value === "string" ? value : JSON.stringify(value));
      return path;
    };
    const controlRun = await write("cutoff-raw-control.json", recording(control));
    const monthlyRun = await write("cutoff-raw-monthly.json", recording(monthly));
    const monthlyQuestions = await write("monthly-questions.json", monthly);

    const recorded = join(dir, "recorded");
    const legacy = await cli("--recorded", "--out", recorded, "--raw-url", release, controlRun);
    assert.equal(legacy.code, 0, legacy.stderr);
    assert.match(await readFile(join(recorded, "cutoff-report.md"), "utf8"), /fixture-primary/);

    const input = await write("input.json", {
      monthly: { questions: monthlyQuestions, recordings: [monthlyRun] },
      control: { questions: "evals/cutoff/questions.json", recordings: [controlRun] },
    });
    const out = join(dir, "monthly");
    await mkdir(dir, { recursive: true });
    const result = await cli("--monthly-input", input, "--raw-url", release, "--out", out);
    assert.equal(result.code, 0, result.stderr);
    assert.match(await readFile(join(out, "2026-11.md"), "utf8"), /Cutoff report for 2026-11/);
    assert.match(await readFile(join(out, "2026-11.svg"), "utf8"), /<svg/);
    const history = JSON.parse(await readFile(join(out, "history.json"), "utf8"));
    assert.equal(history.at(-1).month, "2026-11");
    assert.match(await readFile(join(out, "cutoff-report.md"), "utf8"), /monthly-cutoff:start/);

    const wrongControl = await write("input-bad.json", {
      monthly: { questions: monthlyQuestions, recordings: [monthlyRun] },
      control: { questions: monthlyQuestions, recordings: [controlRun] },
    });
    const rejected = await cli("--monthly-input", wrongControl, "--raw-url", release, "--out", join(dir, "bad"));
    assert.equal(rejected.code, 1);
    assert.match(rejected.stderr, /control question file must match/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
