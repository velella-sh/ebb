import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.js";
import { loadEcosystemSync } from "../src/data/load.js";
import type { LifecycleScan } from "../src/domain.js";
import { addDays, addMonths, buildForecast, renderForecastText } from "../src/forecast.js";
import type { RegistryV2Rule } from "../src/registry.js";

function makeRule(overrides: Partial<RegistryV2Rule> = {}): RegistryV2Rule {
  return {
    id: "nodejs.runtime.eol-20",
    ecosystem: "nodejs",
    purl: "pkg:generic/nodejs",
    vers: "vers:semver/>=20.0.0|<21.0.0",
    event: "end-of-life",
    title: "Node.js 20 reaches end of life",
    summary: "Node.js 20 is EOL.",
    severity: "high",
    deadline: "2026-04-30",
    sources: [{ title: "Node.js schedule", url: "https://nodejs.org/schedule", accessedAt: "2026-01-01" }],
    provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-02", reviewer: "test", method: "manual" },
    ...overrides,
  };
}

test("addDays and addMonths advance UTC ISO calendar dates", () => {
  assert.equal(addDays("2026-01-30", 3), "2026-02-02");
  assert.equal(addMonths("2026-01-15", 12), "2027-01-15");
});

test("buildForecast groups window events, includes unlisted rule deadlines, and rejects invalid today", () => {
  assert.throws(() => buildForecast({ root: ".", findings: [] }, [], "2026-99-99"), /is not a date/);

  const scan: LifecycleScan = {
    root: "/repo",
    findings: [
      {
        id: "f1",
        ruleId: "nodejs.runtime.eol-20",
        detector: "nodejs",
        title: "Node.js 20",
        summary: "Ends soon",
        severity: "medium",
        location: { path: ".nvmrc", line: 1 },
        sources: [{ title: "Node.js", url: "https://nodejs.org", accessedAt: "2026-01-01" }],
      },
      {
        id: "f2",
        ruleId: "custom.unlisted.rule",
        detector: "custom",
        title: "Custom unlisted rule",
        summary: "Custom deadline",
        severity: "low",
        location: { path: "Dockerfile" },
        deadline: "2026-06-15",
        sources: [],
      },
    ],
  };

  const nodate = makeRule({ id: "nodejs.runtime.nodate" });
  delete nodate.deadline;
  const rules: RegistryV2Rule[] = [
    makeRule({ id: "nodejs.runtime.eol-20", deadline: "2026-04-30" }),
    makeRule({ id: "python.runtime.eol-310", ecosystem: "python", title: "Python 3.10", deadline: "2026-04-10" }),
    makeRule({ id: "nodejs.runtime.eol-18", deadline: "2025-04-30" }),
    nodate,
  ];

  const forecast = buildForecast(scan, rules, "2026-04-01", 6);
  assert.equal(forecast.schemaVersion, "ebb.forecast.v1");
  assert.equal(forecast.until, "2026-10-01");
  assert.equal(forecast.total, 3);
  assert.equal(forecast.affecting, 2);
  assert.deepEqual(
    forecast.groups.map((g) => g.month),
    ["2026-04", "2026-06"],
  );
  assert.deepEqual(
    forecast.groups[0]!.events.map((e) => e.ruleId),
    ["python.runtime.eol-310", "nodejs.runtime.eol-20"],
  );
  assert.deepEqual(forecast.groups[0]!.events[1]!.findings, [{ id: "f1", path: ".nvmrc", line: 1 }]);
  assert.equal(forecast.groups[1]!.events[0]!.source, "");
  assert.deepEqual(forecast.groups[1]!.events[0]!.findings, [{ id: "f2", path: "Dockerfile" }]);

  const text = renderForecastText(forecast);
  assert.match(text, /Forecast from 2026-04-01 to 2026-10-01 \(6 months\)/);
  assert.match(text, /\.nvmrc:1/);
  assert.match(text, /Dockerfile/);
  assert.match(text, /1 other dated event in the window/);
});

test("renderForecastText handles empty affecting events and singular months/others", () => {
  const forecast = buildForecast({ root: ".", findings: [] }, [], "2026-04-01", 1);
  const text = renderForecastText(forecast);
  assert.match(text, /\(1 month\)/);
  assert.match(text, /Nothing in this repository reaches a dated end of life in this window\./);
  assert.match(text, /0 other dated events/);
});

test("vendor dates follow the matched release line without changing the grouped finding", () => {
  const examples = [
    ["pkg:generic/python", "3.8.7", "python.runtime.eol-3.9-and-older", "2024-10-07"],
    ["pkg:generic/python", "3.8.7", "python.runtime.eol-3.10-and-older", "2024-10-07"],
    ["pkg:docker/library/node", "12.0.0", "container.node.eol-21-and-older", "2022-04-30"],
    ["pkg:docker/library/mysql", "5.6.36", "container.mysql.eol-8.0-and-older", "2021-02-01"],
    ["pkg:docker/library/golang", "1.21.6", "container.golang.eol-1.25-and-older", "2024-08-13"],
    ["pkg:docker/library/alpine", "3.14.0", "container.alpine.eol-3.20-and-older", "2023-05-01"],
    ["pkg:docker/library/alpine", "3.19.0", "container.alpine.eol-3.20-and-older", "2025-11-01"],
    ["pkg:docker/library/mysql", "1.0.0", "container.mysql.eol-8.0-and-older", null],
  ] as const;
  for (const [purl, version, id, date] of examples) {
    const result = check(purl, version);
    assert.equal(result.status, "end-of-life", `${purl}@${version}`);
    assert.equal(result.matches.find((match) => match.ruleId === id)?.date, date, `${id}@${version}`);
  }
});

test("forecast replay attaches grouped pins only to their own in-window dates", () => {
  const rule = loadEcosystemSync("container").find(({ id }) => id === "container.alpine.eol-3.20-and-older")!;
  const finding = {
    id: "old-alpine",
    ruleId: rule.id,
    detector: "container",
    title: rule.title,
    summary: rule.summary,
    severity: rule.severity,
    location: { path: "Containerfile", line: 1 },
    deadline: "2026-04-01",
    sources: rule.sources,
  };
  const scan = {
    root: ".",
    findings: [
      { ...finding, version: "3.14" },
      { ...finding, id: "alpine-3.18", version: "3.18.6" },
      { ...finding, id: "alpine-3.19", version: "3.19.0" },
      { ...finding, id: "unknown-version" },
    ],
  };
  const forecast = buildForecast(scan, [rule], "2025-03-01", 36);
  assert.deepEqual(
    forecast.groups.flatMap(({ events }) => events.map(({ date, findings }) => [date, findings.map(({ id }) => id)])),
    [
      ["2025-05-09", ["alpine-3.18"]],
      ["2025-11-01", ["alpine-3.19"]],
      ["2026-04-01", []],
    ],
  );
  assert.equal(forecast.affecting, 2);
});

test("CLI forecast command supports text and JSON output with a fixed date", async () => {
  const { runCli } = await import("../src/cli.js");

  function createMockIo() {
    let stdout = "";
    let stderr = "";
    return {
      io: {
        stdout: {
          write(str: string) {
            stdout += str;
            return true;
          },
        },
        stderr: {
          write(str: string) {
            stderr += str;
            return true;
          },
        },
      },
      get stdout() {
        return stdout;
      },
      get stderr() {
        return stderr;
      },
    };
  }

  // Text format
  const mockText = createMockIo();
  const codeText = await runCli(["forecast", "--as-of", "2026-04-01", "--months", "6"], mockText.io);
  assert.equal(codeText, 0);
  assert.match(mockText.stdout, /Forecast from 2026-04-01 to 2026-10-01 \(6 months\)/);
  assert.match(mockText.stdout, /2026-04/);

  // JSON format
  const mockJson = createMockIo();
  const codeJson = await runCli(["forecast", "--as-of", "2026-04-01", "--months", "6", "--json"], mockJson.io);
  assert.equal(codeJson, 0);
  const parsed = JSON.parse(mockJson.stdout) as {
    schemaVersion: string;
    today: string;
    until: string;
    months: number;
    groups: Array<{ month: string; events: unknown[] }>;
  };
  assert.equal(parsed.schemaVersion, "ebb.forecast.v1");
  assert.equal(parsed.today, "2026-04-01");
  assert.equal(parsed.until, "2026-10-01");
  assert.equal(parsed.months, 6);
  assert.ok(Array.isArray(parsed.groups));
});
