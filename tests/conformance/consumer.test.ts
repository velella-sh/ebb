import assert from "node:assert/strict";
import { test } from "node:test";
import { runConsumer } from "../../src/conformance/consumer.js";

const vector = { id: "example", expected: { answer: [] }, schemes: ["npm"], profiles: ["optional"] };
const childScript = `import {createInterface} from 'node:readline';
for await (const line of createInterface({input: process.stdin})) {
  switch (process.argv[1]) {
    case 'hang': await new Promise(resolve => setTimeout(resolve, 60000)); break;
    case 'crash': process.exit(3); break;
    case 'bad-json': console.log('not json'); break;
    case 'wrong': console.log('{}'); break;
    default: console.log(JSON.stringify({answer: Object.hasOwn(JSON.parse(line), 'expected') ? ['leaked'] : []}));
  }
}`;
const command = (mode = "pass"): [string, ...string[]] => [
  process.execPath,
  "--input-type=module",
  "-e",
  childScript,
  "--",
  mode,
];

test("consumer uses JSON lines without sending expectations and skips unavailable capabilities", async () => {
  assert.deepEqual(await runConsumer(command(), [vector, { ...vector, id: "second" }]), [
    { id: "example", status: "pass" },
    { id: "second", status: "pass" },
  ]);
  assert.equal((await runConsumer(command(), [vector], { profiles: [] }))[0]?.status, "skipped");
  assert.equal((await runConsumer(command(), [vector], { schemes: ["maven"] }))[0]?.status, "skipped");
});

test("consumer reports mismatches, bad JSON, crashes and hangs", async () => {
  for (const [mode, reason] of [
    ["wrong", /expected/],
    ["bad-json", /invalid JSON/],
    ["crash", /exited|EPIPE/],
    ["hang", /no reply within/],
  ] as const) {
    const [result] = await runConsumer(command(mode), [vector], { timeoutMs: mode === "hang" ? 200 : 5000 });
    assert.equal(result?.status, "fail", mode);
    assert.match(result.reason ?? "", reason, mode);
  }
});
