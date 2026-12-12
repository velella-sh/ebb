import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCountdownRowsFromUpcoming,
  COUNTDOWN_MAX_TICKS,
  type CountdownIo,
  type CountdownRow,
  countdownColor,
  formatCountdown,
  runCountdown,
} from "../src/countdown.js";
import { buildForecast } from "../src/forecast.js";

const now = Date.parse("2026-04-01T00:00:00Z");
const items = [
  { title: "Alpha", deadline: "2026-04-11", ruleId: "rule.alpha", purl: "pkg:npm/alpha" },
  { title: "Alpha", deadline: "2026-05-01", ruleId: "rule.alpha2", purl: "pkg:npm/alpha2" },
  { purl: "pkg:npm/beta", deadline: "2026-06-01", ruleId: "rule.beta" },
  { deadline: "2026-07-01", ruleId: "rule.gamma" },
];

function fakeIo(isTTY: boolean) {
  const writes: string[] = [];
  const state = { tick: undefined as (() => void) | undefined, interrupt: undefined as (() => void) | undefined };
  const calls = { cleared: 0, disposed: 0, intervalMs: 0 };
  const io: CountdownIo = {
    isTTY,
    write: (text) => {
      writes.push(text);
    },
    setInterval: (callback, ms) => {
      state.tick = callback;
      calls.intervalMs = ms;
      return "timer";
    },
    clearInterval: () => {
      calls.cleared += 1;
    },
    onInterrupt: (handler) => {
      state.interrupt = handler;
      return () => {
        calls.disposed += 1;
      };
    },
  };
  return { io, writes, state, calls };
}

test("upcoming rows deduplicate subjects, fall back to purl or rule id, and honor the limit", () => {
  const rows = buildCountdownRowsFromUpcoming(items, { now });
  assert.deepEqual(
    rows.map((row) => row.subject),
    ["Alpha", "pkg:npm/beta", "rule.gamma"],
  );
  assert.equal(rows[0]?.remainingSeconds, 10 * 86_400);
  assert.deepEqual(rows[2]?.location, { path: "" });
  assert.equal(buildCountdownRowsFromUpcoming(items, { now, limit: 1 }).length, 1);
});

test("runCountdown prints a single upcoming frame off a terminal", async () => {
  const { io, writes } = fakeIo(false);
  const code = await runCountdown({ upcoming: { items }, now, asOf: "2026-04-01", io });
  assert.equal(code, 0);
  assert.equal(writes.length, 1);
  assert.match(writes[0] ?? "", /Lifecycle countdown as of 2026-04-01/u);
  assert.match(writes[0] ?? "", /Alpha/u);
  assert.doesNotMatch(writes[0] ?? "", /\u001b\[/u);
});

test("runCountdown reports the upcoming empty state and an empty default state", async () => {
  const upcomingEmpty = fakeIo(false);
  await runCountdown({ upcoming: { items: [] }, now, asOf: "2026-04-01", io: upcomingEmpty.io });
  assert.match(upcomingEmpty.writes[0] ?? "", /No upcoming lifecycle deadlines found within this window\./u);
  const none = fakeIo(false);
  await runCountdown({ now, asOf: "2026-04-01", io: none.io });
  assert.match(none.writes[0] ?? "", /No dated lifecycle deadlines affect this repository\./u);
});

test("runCountdown recomputes explicit rows against the current time", async () => {
  const rows: CountdownRow[] = [
    { subject: "Row", deadline: "2026-04-02", remainingSeconds: 0, ruleId: "r", location: { path: "p" } },
  ];
  const { io, writes } = fakeIo(true);
  const code = await runCountdown({ rows, now, asOf: "2026-04-01", once: true, color: false, io });
  assert.equal(code, 0);
  assert.match(writes[0] ?? "", /1d/u);
});

test("runCountdown animates on a terminal, rewriting frames until the last tick", async () => {
  const { io, writes, state, calls } = fakeIo(true);
  const rows: CountdownRow[] = [
    { subject: "Row", deadline: "2026-04-02", remainingSeconds: 0, ruleId: "r", location: { path: "p" } },
  ];
  const pending = runCountdown({ rows, now, asOf: "2026-04-01", color: true, io });
  assert.equal(calls.intervalMs, 1000);
  for (let i = 0; i < COUNTDOWN_MAX_TICKS; i++) state.tick?.();
  assert.equal(await pending, 0);
  assert.equal(writes.length, 1 + COUNTDOWN_MAX_TICKS);
  assert.match(writes[1] ?? "", /^\u001b\[\d+A/u);
  assert.match(writes[1] ?? "", /\u001b\[/u);
  assert.equal(calls.cleared, 1);
  assert.equal(calls.disposed, 1);
});

test("runCountdown returns 130 on interrupt and ignores later finishes", async () => {
  const { io, state, calls } = fakeIo(true);
  const pending = runCountdown({ upcoming: { items }, now, asOf: "2026-04-01", color: false, io });
  state.interrupt?.();
  state.interrupt?.();
  assert.equal(await pending, 130);
  assert.equal(calls.cleared, 1);
  assert.equal(calls.disposed, 1);
});

test("runCountdown builds forecast rows with a limit through the default io on a pipe", async () => {
  const writes: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((text: string) => {
    writes.push(String(text));
    return true;
  }) as typeof process.stdout.write;
  try {
    const code = await runCountdown({
      forecast: buildForecast({ root: ".", findings: [] }, [], "2026-04-01", 24),
      now,
      asOf: "2026-04-01",
      limit: 1,
      once: true,
    });
    assert.equal(code, 0);
  } finally {
    process.stdout.write = original;
  }
  assert.ok(writes.join("").includes("Lifecycle countdown"));
});

test("countdown color and duration helpers cover each boundary", () => {
  assert.equal(countdownColor(-1), "dim");
  assert.equal(countdownColor(10 * 86_400), "red");
  assert.equal(countdownColor(60 * 86_400), "yellow");
  assert.equal(countdownColor(200 * 86_400), "green");
  assert.equal(formatCountdown(-86_400), "ended 1 day ago");
  assert.equal(formatCountdown(90_061), "1d 01h 01m 01s");
});
