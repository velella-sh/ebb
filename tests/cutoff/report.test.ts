import assert from "node:assert/strict";
import { execFileSync, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderPrompt } from "../../evals/cutoff/context.js";
import { methodSha256, readMethod } from "../../evals/cutoff/method.js";
import { readQuestions } from "../../evals/cutoff/questions.js";
import {
  arms,
  questionSetSha256,
  type RecordedRun,
  recordedSchema,
  scoreRecorded,
} from "../../evals/cutoff/recorded.js";
import {
  measureCutoffMonth,
  renderCutoffHistory,
  renderRecordedReport,
  wilson,
} from "../../tools/bench/cutoff-report.js";
import { promisify } from "node:util";

const source = await readQuestions("evals/cutoff/questions.json");
const set = { ...source, questions: source.questions.slice(0, 12) };
const rawUrl = "https://github.com/velella-sh/ebb/releases/tag/cutoff-test";
const run: RecordedRun = {
  schemaVersion: recordedSchema,
  origin: "provider-api",
  questionSetSha256: questionSetSha256(set),
  provider: "test-provider",
  model: "fixture-primary",
  date: "2026-11-12",
  cutoff: "2025-07",
  cutoffSource: "https://example.test/model",
  settings: { temperature: 0, maxOutputTokens: 32 },
  answers: set.questions.flatMap((question, index) =>
    arms.map((arm) => ({
      questionId: question.id,
      arm,
      prompt: renderPrompt(set, question, arm),
      raw: arm === "baseline" || index < 3 ? " PICK A " : "PASS",
    })),
  ),
};

test("requires exact prompts, the pinned question set, and complete matched arms", () => {
  assert.equal(scoreRecorded(set, run).length, 24);
  assert.throws(() => scoreRecorded(set, { ...run, answers: run.answers.slice(1) }), /every question and arm/u);
  assert.throws(
    () => scoreRecorded(set, { ...run, answers: [run.answers[1]!, ...run.answers.slice(1)] }),
    /without duplicates/u,
  );
  assert.throws(
    () => scoreRecorded(set, { ...run, answers: [{ ...run.answers[0]!, prompt: "changed" }, ...run.answers.slice(1)] }),
    /Recorded prompt does not match/u,
  );
  assert.throws(() => scoreRecorded(source, run), /question-set digest/u);
  assert.throws(() => renderRecordedReport(set, [run, run], rawUrl), /Duplicate provider and model/u);
  assert.throws(() => renderRecordedReport(set, [run], "https://example.test/raw"), /Ebb GitHub release URL/u);
});

test("model and answer input order cannot change the comparison, accessible card, or audit sample", () => {
  const second = { ...run, model: "fixture-secondary" };
  const result = renderRecordedReport(set, [second, run], rawUrl);
  assert.deepEqual(
    result,
    renderRecordedReport(set, [{ ...run, answers: [...run.answers].reverse() }, second], rawUrl),
  );
  assert.equal(result.audit.origin, "provider-api");
  assert.equal(result.audit.questionSetSha256, questionSetSha256(set));
  assert.equal(result.audit.total, 48);
  assert.equal(result.audit.rows.length, 20);
  assert.equal(new Set(result.audit.rows.map(({ id }) => id)).size, 20);
  assert.equal(result.audit.rows[0]!.id, "test-provider/fixture-primary/ci-images-002/baseline");
  assert.equal(
    createHash("sha256").update(result.page).digest("hex"),
    "42a5b82f592ff0f5685ee130923e5f3dc402fbb9689a589c6dadd25fa18a165a",
  );
  assert.match(result.page, /\| Baseline \| 12 \| \d+\/12/u);
  assert.match(result.page, /\| With Ebb \| 12 \| \d+\/12/u);
  assert.match(result.svg, /width="1200" height="630".*aria-labelledby="cutoff-title cutoff-desc"/u);
  const headline = /Baseline \*\*(\d+\.\d+%)\*\* · With Ebb \*\*(\d+\.\d+%)\*\*/u.exec(result.page);
  assert.ok(headline);
  const frontmatter = result.page.split("---\n")[1]!;
  assert.ok(frontmatter.includes(`description: fixture-primary · Baseline ${headline[1]} · With Ebb ${headline[2]}`));
  assert.doesNotMatch(frontmatter, /^image:/mu);
  assert.ok(result.svg.includes(`Baseline ${headline[1]}. With Ebb ${headline[2]}.`));
  assert.ok(result.svg.includes(`>${headline[1]}</text>`));
  assert.ok(result.svg.includes(`>${headline[2]}</text>`));
  assert.ok(result.svg.includes(`Lifecycle reference date ${set.asOf} UTC`));
  assert.doesNotMatch(result.svg, /<(?:script|image|foreignObject)\b/u);
});

test("the standalone preview audit identifies its synthetic source and pinned question set", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "ebb-cutoff-report-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  execFileSync(process.execPath, ["dist/tools/bench/cutoff-report.js", "--preview", "--out", out]);
  const audit = JSON.parse(await readFile(join(out, "preview-audit.json"), "utf8"));
  assert.equal(audit.origin, "synthetic-fixture");
  assert.equal(audit.questionSetSha256, questionSetSha256(source));
  assert.equal(audit.rows.length, 20);
});

test("Wilson intervals retain exact boundary rates and match a two-sided reference example", () => {
  assert.equal(wilson(0, 150)[0], 0);
  assert.equal(wilson(150, 150)[1], 1);
  assert.deepEqual(
    wilson(5, 10).map((value) => value.toFixed(5)),
    ["0.23659", "0.76341"],
  );
});

test("three fixture months produce stable history, Wilson rates, month pages, and a card without crossing method IDs", async () => {
  const method = await readMethod();
  const firstMonth = { ...set, asOf: "2026-11-01" };
  const monthlyRun = {
    ...run,
    methodId: method.id,
    methodSha256: methodSha256(method),
    questionSetSha256: questionSetSha256(firstMonth),
    answers: run.answers.map((answer) => ({
      ...answer,
      prompt: renderPrompt(firstMonth, firstMonth.questions.find(({ id }) => id === answer.questionId)!, answer.arm),
    })),
  };
  const staged = { asset: "cutoff-raw-fixture.json", sha256: "a".repeat(64) };
  const first = measureCutoffMonth(
    method,
    {
      monthly: { questions: firstMonth, recordings: [{ ...staged, run: monthlyRun }] },
      control: {
        questions: set,
        recordings: [{ ...staged, run: { ...run, methodId: method.id, methodSha256: methodSha256(method) } }],
      },
    },
    "https://github.com/velella-sh/ebb/releases/tag/cutoff-2026-11-12",
  );
  const second = { ...first, month: "2026-12", date: "2026-12-01" };
  const third = {
    ...first,
    month: "2027-01",
    date: "2027-01-01",
    method: { ...first.method, id: "ebb-cutoff-monthly-v2" },
  };
  const rendered = renderCutoffHistory([second, first, third])!;
  assert.deepEqual(rendered, renderCutoffHistory([first, second, third]));
  assert.match(rendered.trendSection, /### ebb-cutoff-monthly-v1[\s\S]+### ebb-cutoff-monthly-v2/u);
  assert.match(rendered.trendSection, /#### test-provider\/fixture-primary/u);
  assert.match(rendered.monthPage, /permalink: \/cutoff-report\/2027-01\//u);
  assert.match(rendered.monthPage, /Signed data 2026\.11\.11/u);
  assert.match(rendered.monthPage, /releases\/download\/cutoff-2026-11-12\/cutoff-raw-fixture\.json/u);
  assert.match(rendered.svg, /width="1200" height="630".*aria-labelledby="cutoff-title cutoff-desc"/u);
  assert.doesNotMatch(rendered.svg, /change from/u);
  assert.match(renderCutoffHistory([first, second])!.svg, /change from 2026-11/u);
});

test("the legacy report rejects mixing a monthly method with an unversioned recording", () => {
  const withMethod = {
    ...run,
    model: "fixture-monthly",
    methodId: "ebb-cutoff-monthly-v1",
    methodSha256: "a".repeat(64),
  };
  assert.throws(() => renderRecordedReport(set, [run, withMethod], rawUrl), /different cutoff methods/u);
});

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
    const result = await exec(process.execPath, ["dist/tools/bench/cutoff-report.js", ...args]);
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
