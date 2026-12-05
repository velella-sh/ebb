import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readMethod, verifyRecordedMethod } from "../../evals/cutoff/method.js";
import { readSnapshots, recordMonth } from "../../evals/cutoff/monthly-record.js";
import { readQuestions } from "../../evals/cutoff/questions.js";
import { type RecordedRun, scoreRecorded } from "../../evals/cutoff/recorded.js";

test("replays both sets for all priced snapshots with one transport retry and no refusal retry", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ebb-cutoff-replay-"));
  const out = join(parent, "records");
  try {
    const [method, source, snapshots] = await Promise.all([
      readMethod(),
      readQuestions("evals/cutoff/questions.json"),
      readSnapshots(),
    ]);
    const control = { ...source, questions: source.questions.slice(0, 1) };
    const sets = { control, monthly: { ...control, asOf: "2027-01-01" } };
    let calls = 0;
    let transportFailed = false;
    const fetchReplay: typeof fetch = async (input, init) => {
      calls++;
      const body = JSON.parse(String(init?.body));
      assert.equal(body.messages.length, 1);
      assert.equal(body.messages[0].role, "user");
      assert.equal(body.temperature, 0);
      if (input === "https://api.anthropic.com/v1/messages") {
        assert.deepEqual(Object.keys(body).sort(), ["max_tokens", "messages", "model", "temperature"]);
        assert.equal(body.max_tokens, method.maxOutputTokens);
        assert.equal(new Headers(init?.headers).get("anthropic-version"), "2023-06-01");
        if (!transportFailed) {
          transportFailed = true;
          throw new TypeError("disconnected");
        }
        return Response.json({ model: body.model, stop_reason: "refusal", content: [] });
      }
      assert.equal(input, "https://api.openai.com/v1/chat/completions");
      assert.equal(body.max_completion_tokens, method.maxOutputTokens);
      assert.equal(body.reasoning_effort, "none");
      return Response.json({ model: body.model, choices: [{ message: { content: "PASS" } }] });
    };
    const approved = { ...method, monthlySpendCapUsd: 1 };
    const files = await recordMonth(approved, sets, snapshots, {
      out,
      date: "2027-01-02",
      fetch: fetchReplay,
      keys: { openai: "fixture", anthropic: "fixture" },
    });
    assert.equal(calls, 17);
    assert.equal((await readdir(out)).length, 8);
    for (const kind of ["control", "monthly"] as const) {
      for (const path of files[kind]) {
        const run = JSON.parse(await readFile(path, "utf8")) as RecordedRun;
        verifyRecordedMethod(approved, run);
        assert.equal(scoreRecorded(sets[kind], run).length, 2);
        if (run.provider === "anthropic")
          assert.deepEqual(
            run.answers.map(({ raw }) => raw),
            ["REFUSAL", "REFUSAL"],
          );
      }
    }
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
