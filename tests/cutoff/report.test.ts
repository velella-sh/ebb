import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderPrompt } from "../../evals/cutoff/context.js";
import { readQuestions } from "../../evals/cutoff/questions.js";
import {
  arms,
  questionSetSha256,
  type RecordedRun,
  recordedSchema,
  scoreRecorded,
} from "../../evals/cutoff/recorded.js";
import { renderRecordedReport, wilson } from "../../tools/cutoff-report.js";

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
    "b9f1e0b950cefa79e4d3f4d0cf27082de997bee3ff80bf4dd27e37a89dfa58bf",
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
  execFileSync(process.execPath, ["dist/tools/cutoff-report.js", "--preview", "--out", out]);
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
