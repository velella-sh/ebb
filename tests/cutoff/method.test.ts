import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { methodSha256, monthQuestions, readMethod, verifyRecordedMethod } from "../../evals/cutoff/method.js";
import { readQuestions } from "../../evals/cutoff/questions.js";
import type { RegistryV2Rule } from "../../src/registry.js";

test("the cutoff method is frozen and a recording with a mismatched digest cannot be used", async () => {
  const method = await readMethod();
  const settings = { temperature: method.temperature, maxOutputTokens: method.maxOutputTokens };
  const recording = { settings, methodId: method.id, methodSha256: methodSha256(method) };
  assert.doesNotThrow(() => verifyRecordedMethod(method, recording));
  assert.throws(() => verifyRecordedMethod(method, { ...recording, methodSha256: "0".repeat(64) }), /does not match/u);
});

test("monthly choices are regenerated reproducibly on the first day using only available evidence", async () => {
  const control = await readQuestions("evals/cutoff/questions.json");
  const question = control.questions.find(({ id }) => id === "container-001")!;
  const registry = JSON.parse(await readFile("registry/container.json", "utf8")) as { rules: RegistryV2Rule[] };
  const release = { version: "2026.12.04", sha256: "a".repeat(64), createdAt: "2026-12-04T00:00:00Z" };
  const source = { ...control, questions: [question, control.questions[0]!] };
  const first = monthQuestions(source, registry.rules, release, "2027-01-01");
  const second = monthQuestions(source, registry.rules, release, "2027-01-01");
  assert.equal(first.questions.length, 1);
  assert.equal(first.asOf, "2027-01-01");
  assert.equal(first.sha256, release.sha256);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.throws(() => monthQuestions(source, registry.rules, release, "2026-12-01"), /available by that day/u);
  assert.throws(() => monthQuestions(source, registry.rules, release, "2027-01-02"), /first UTC day/u);
});
