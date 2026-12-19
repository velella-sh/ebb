import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCountdownRows,
  countdownColor,
  formatCountdown,
  renderCountdown,
  renderCountdownJson,
  runCountdown,
  buildCountdownRowsFromUpcoming,
  COUNTDOWN_MAX_TICKS,
  type CountdownIo,
  type CountdownRow,
} from "../src/countdown.js";
import { buildForecast } from "../src/forecast.js";
import { type RegistryV2Rule } from "../src/registry.js";

function sampleForecast() {
  const rules: RegistryV2Rule[] = [
    {
      id: "rule.soon",
      ecosystem: "npm",
      purl: "pkg:npm/soon",
      vers: "vers:npm/*",
      event: "end-of-life",
      title: "Soon package",
      summary: "Ends in 10 days",
      severity: "high",
      deadline: "2026-04-11",
      sources: [{ title: "s", url: "https://example.com/soon", accessedAt: "2026-01-01" }],
      provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
    },
    {
      id: "rule.soon.duplicate-title",
      ecosystem: "npm",
      purl: "pkg:npm/soon2",
      vers: "vers:npm/*",
      event: "end-of-life",
      title: "Soon package",
      summary: "Later duplicate title",
      severity: "medium",
      deadline: "2026-06-01",
      sources: [{ title: "s", url: "https://example.com/soon2", accessedAt: "2026-01-01" }],
      provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
    },
    {
      id: "rule.medium",
      ecosystem: "nodejs",
      purl: "pkg:generic/nodejs",
      vers: "vers:semver/*",
      event: "end-of-support",
      title: "Node.js 22",
      summary: "Medium window",
      severity: "medium",
      deadline: "2026-06-01",
      sources: [{ title: "s", url: "https://example.com/node", accessedAt: "2026-01-01" }],
      provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
    },
    {
      id: "rule.far",
      ecosystem: "python",
      purl: "pkg:generic/python",
      vers: "vers:pypi/*",
      event: "scheduled-end-of-life",
      title: "Python 3.12",
      summary: "Far window",
      severity: "low",
      deadline: "2027-04-01",
      sources: [{ title: "s", url: "https://example.com/py", accessedAt: "2026-01-01" }],
      provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
    },
  ];
  return buildForecast(
    {
      root: ".",
      findings: [
        {
          id: "1",
          ruleId: "rule.soon",
          detector: "npm",
          title: "Soon package",
          summary: "",
          severity: "high",
          location: { path: "package.json", line: 4 },
          sources: [],
        },
        {
          id: "1b",
          ruleId: "rule.soon.duplicate-title",
          detector: "npm",
          title: "Soon package",
          summary: "",
          severity: "medium",
          location: { path: "package.json", line: 5 },
          sources: [],
        },
        {
          id: "2",
          ruleId: "rule.medium",
          detector: "nodejs",
          title: "Node.js 22",
          summary: "",
          severity: "medium",
          location: { path: ".nvmrc" },
          sources: [],
        },
        {
          id: "3",
          ruleId: "rule.far",
          detector: "python",
          title: "Python 3.12",
          summary: "",
          severity: "low",
          location: { path: ".python-version" },
          sources: [],
        },
      ],
    },
    rules,
    "2026-04-01",
    24,
  );
}

test("countdown helpers classify colors, format remaining time, deduplicate rows, and render frames", () => {
  assert.equal(countdownColor(-1), "dim");
  assert.equal(countdownColor(10 * 86_400), "red");
  assert.equal(countdownColor(60 * 86_400), "yellow");
  assert.equal(countdownColor(200 * 86_400), "green");

  assert.equal(formatCountdown(-86_400), "ended 1 day ago");
  assert.equal(formatCountdown(-2 * 86_400), "ended 2 days ago");
  assert.equal(formatCountdown(90_061), "1d 01h 01m 01s");

  const forecast = sampleForecast();
  const now = Date.parse("2026-04-01T00:00:00Z");
  const rows = buildCountdownRows(forecast, { now, limit: 3 });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], {
    subject: "Soon package",
    deadline: "2026-04-11",
    remainingSeconds: 10 * 86_400,
    ruleId: "rule.soon",
    location: { path: "package.json", line: 4 },
  });
  assert.equal(rows[1]!.location.line, undefined);

  assert.match(renderCountdown([]), /No dated lifecycle deadlines affect this repository\./);
  const plain = renderCountdown(rows, { asOf: "2026-04-01", barWidth: 10, color: false });
  assert.match(plain, /Lifecycle countdown as of 2026-04-01/);
  assert.match(plain, /10d 00h 00m 00s/);

  const colored = renderCountdown([...rows, { ...rows[0]!, remainingSeconds: -86_400 }], { color: true });
  assert.match(colored, /\u001b\[31m/);
  assert.match(colored, /\u001b\[2m/);

  const json = JSON.parse(renderCountdownJson(rows, now)) as { schemaVersion: string; rows: unknown[] };
  assert.equal(json.schemaVersion, "ebb.countdown.v1");
  assert.equal(json.rows.length, 3);
});

test("runCountdown prints once off-TTY, animates 6 frames on TTY, and exits 130 on SIGINT", async () => {
  const forecast = sampleForecast();
  const now = Date.parse("2026-04-01T00:00:00Z");
  const writes: string[] = [];

  const onceCode = await runCountdown({
    forecast,
    now,
    asOf: "2026-04-01",
    once: true,
    color: false,
    io: {
      isTTY: false,
      write: (text) => writes.push(text),
      setInterval: () => {
        throw new Error("should not schedule interval when once=true");
      },
      clearInterval: () => {},
      onInterrupt: () => () => {},
    },
  });
  assert.equal(onceCode, 0);
  assert.equal(writes.length, 1);

  let intervalCb: (() => void) | undefined;
  let cleared = 0;
  let disposed = 0;
  const ttyWrites: string[] = [];
  const animatedPromise = runCountdown({
    forecast,
    now,
    asOf: "2026-04-01",
    limit: 2,
    io: {
      isTTY: true,
      write: (text) => ttyWrites.push(text),
      setInterval: (cb) => {
        intervalCb = cb;
        return 42;
      },
      clearInterval: () => {
        cleared += 1;
      },
      onInterrupt: () => () => {
        disposed += 1;
      },
    },
  });
  for (let i = 0; i < 6; i++) intervalCb!();
  assert.equal(await animatedPromise, 0);
  assert.equal(ttyWrites.length, 7);
  assert.equal(cleared, 1);
  assert.equal(disposed, 1);

  let sigintHandler: (() => void) | undefined;
  const interruptedPromise = runCountdown({
    forecast,
    now,
    asOf: "2026-04-01",
    io: {
      isTTY: true,
      write: () => {},
      setInterval: () => 99,
      clearInterval: () => {},
      onInterrupt: (handler) => {
        sigintHandler = handler;
        return () => {};
      },
    },
  });
  sigintHandler!();
  assert.equal(await interruptedPromise, 130);
});

test("runCountdown with upcoming items supports TTY, non-TTY, and respects NO_COLOR", async () => {
  const upcomingItems = [
    {
      title: "Node.js 20",
      deadline: "2026-04-30",
      ruleId: "node.eol-20",
      purl: "pkg:generic/node",
    },
    {
      title: "Python 3.10",
      deadline: "2026-10-01",
      ruleId: "python.eol-310",
      purl: "pkg:generic/python",
    },
  ];
  const now = Date.parse("2026-04-01T00:00:00Z");

  // Non-TTY: prints plain text once without animation
  const nonTtyWrites: string[] = [];
  const nonTtyCode = await runCountdown({
    upcoming: { items: upcomingItems },
    now,
    asOf: "2026-04-01",
    io: {
      isTTY: false,
      write: (text) => nonTtyWrites.push(text),
      setInterval: () => {
        throw new Error("should not be called");
      },
      clearInterval: () => {},
      onInterrupt: () => () => {},
    },
  });
  assert.equal(nonTtyCode, 0);
  assert.equal(nonTtyWrites.length, 1);
  assert.match(nonTtyWrites[0]!, /Node\.js 20/);
  assert.match(nonTtyWrites[0]!, /Python 3\.10/);
  assert.doesNotMatch(nonTtyWrites[0]!, /\u001b\[/); // Plain text, no ANSI

  // TTY respects NO_COLOR
  const prevNoColor = process.env.NO_COLOR;
  try {
    process.env.NO_COLOR = "1";
    const noColorWrites: string[] = [];
    await runCountdown({
      upcoming: { items: upcomingItems },
      now,
      asOf: "2026-04-01",
      once: true,
      io: {
        isTTY: true,
        write: (text) => noColorWrites.push(text),
        setInterval: () => 1,
        clearInterval: () => {},
        onInterrupt: () => () => {},
      },
    });
    assert.equal(noColorWrites.length, 1);
    assert.doesNotMatch(noColorWrites[0]!, /\u001b\[/);
  } finally {
    if (prevNoColor !== undefined) process.env.NO_COLOR = prevNoColor;
    else delete process.env.NO_COLOR;
  }
});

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
  const limited = fakeIo(false);
  await runCountdown({ upcoming: { items }, now, asOf: "2026-04-01", io: limited.io, limit: 1 });
  assert.match(limited.writes.join(""), /Alpha/);
  assert.doesNotMatch(limited.writes.join(""), /beta/);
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
