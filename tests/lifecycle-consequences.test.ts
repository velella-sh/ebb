import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { asOf, check, timeline } from "../src/index.js";
import { McpServer } from "../src/mcp/index.js";
import type {
  ConsequenceEvent,
  ConsequenceMilestone,
  LifecycleConsequencesDocument,
  RegistryV2Rule,
} from "../src/index.js";
import { generateStaticApi } from "../tools/static-api/generate.js";

const root = resolve(".");
const directory = join(root, "tests/conformance/lifecycle-consequences");
const positive = JSON.parse(readFileSync(join(directory, "positive.json"), "utf8")) as LifecycleConsequencesDocument;
const cases = JSON.parse(readFileSync(join(directory, "cases.json"), "utf8")) as {
  purl: string;
  version: string;
  cases: { id: string; asOf: string; statuses: Record<string, string> }[];
};
const fixture = JSON.parse(readFileSync(join(directory, "rules.json"), "utf8")) as { rules: RegistryV2Rule[] };
const fixtureRule = fixture.rules[0]!;

function statusMap(document: LifecycleConsequencesDocument) {
  return Object.fromEntries(
    document.operations.map((operation) => [`${operation.operation}/${operation.scope}`, operation.status]),
  );
}

test("a Lambda line exposes separate deprecation, creation and update milestones with no inferred shutdown", () => {
  const purl = "pkg:generic/aws-lambda-runtime/nodejs22.x";
  const result = check(purl, "1.0.0", { asOf: "2027-08-01" });
  assert.equal(result.status, "scheduled");
  const match = result.matches.find(({ ruleId }) => ruleId === "serverless.aws-lambda.nodejs22.x");
  assert.ok(match);
  assert.equal(match.event, "scheduled");
  assert.equal(match.date, "2027-05-30");
  assert.deepEqual(
    match.consequences?.milestones.map(({ event }) => event),
    ["deprecation", "creation-block", "update-block"],
  );
  assert.ok(match.consequences?.milestones.every(({ source }) => source.pointer.startsWith("/supported/nodejs22.x/")));

  const document = timeline(purl, "1.0.0", { asOf: "2027-08-01" });
  assert.deepEqual(
    document.milestones.map(({ event }) => event),
    ["deprecation", "creation-block", "update-block"],
  );
  assert.deepEqual(statusMap(document), {
    "use/runtime": "deprecated",
    "create/function": "blocked",
    "update/function": "available",
  });
  assert.ok(!document.milestones.some(({ event }) => event === "shutdown"));

  const dayBefore = statusMap(timeline(purl, "1.0.0", { asOf: "2027-07-28" }));
  assert.equal(dayBefore["create/function"], "available");
  assert.equal(statusMap(timeline(purl, "1.0.0", { asOf: "2027-07-29" }))["create/function"], "blocked");
  assert.equal(statusMap(timeline(purl, "1.0.0", { asOf: "2027-08-30" }))["update/function"], "available");
  assert.equal(statusMap(timeline(purl, "1.0.0", { asOf: "2027-08-31" }))["update/function"], "blocked");
  for (const operation of document.operations) assert.ok(operation.evidence.length > 0);
});

test("fixed fixtures evaluate each operation independently and require evidence before availability", () => {
  for (const item of cases.cases) {
    const document = timeline(cases.purl, cases.version, { asOf: item.asOf, rules: fixture.rules });
    assert.deepEqual(statusMap(document), item.statuses, item.id);
    for (const operation of document.operations) {
      assert.ok(operation.evidence.length > 0, `${item.id}: ${operation.operation}/${operation.scope}`);
      assert.ok(operation.evidence.every((id) => document.milestones.some((milestone) => milestone.id === id)));
    }
  }
  const uncertain = timeline(cases.purl, cases.version, { asOf: "2027-04-05", rules: fixture.rules });
  const update = uncertain.milestones.find(({ event }) => event === "update-block");
  assert.ok(update?.range);
  assert.equal(update.datePrecision, "range");
});

test("effects map from explicit milestones and unmentioned effects are not inferred", () => {
  const expected: Record<ConsequenceEvent, string> = {
    deprecation: "deprecated",
    "maintenance-end": "restricted",
    "security-end": "restricted",
    "creation-block": "blocked",
    "update-block": "blocked",
    billing: "restricted",
    "forced-upgrade": "restricted",
    "api-disablement": "blocked",
    shutdown: "blocked",
  };
  for (const [event, status] of Object.entries(expected) as [ConsequenceEvent, string][]) {
    const rule = {
      ...fixtureRule,
      id: `example.service.${event}`,
      consequences: [
        {
          id: "effect",
          event,
          operation: "create" as const,
          scope: "resource" as const,
          date: "2027-02-01",
          datePrecision: "day" as const,
          projection: "documented" as const,
          source: fixtureRule.consequences![0]!.source,
        },
      ],
    };
    const document = timeline(rule.purl, "1.0.0", { asOf: "2027-02-01", rules: [rule] });
    assert.equal(statusMap(document)["create/resource"], status, event);
  }
  const lambda = timeline("pkg:generic/aws-lambda-runtime/nodejs22.x", "1.0.0", { asOf: "2027-08-01" });
  assert.ok(
    !lambda.milestones.some(({ event }) =>
      ["billing", "forced-upgrade", "api-disablement", "shutdown"].includes(event),
    ),
  );
});

test("milestones order by effective precision, keep ties stable, and revisions leave unaffected facts stable", () => {
  const source = fixtureRule.consequences![0]!.source;
  const rule = {
    ...fixtureRule,
    id: "example.service.ordering",
    consequences: [
      {
        id: "month",
        event: "maintenance-end" as const,
        operation: "use" as const,
        scope: "service" as const,
        date: "2027-05",
        datePrecision: "month" as const,
        projection: "documented" as const,
        source,
      },
      {
        id: "range",
        event: "update-block" as const,
        operation: "update" as const,
        scope: "resource" as const,
        range: { from: "2027-05-01", to: "2027-06-01" },
        datePrecision: "range" as const,
        projection: "projected" as const,
        source,
      },
      {
        id: "day-b",
        event: "creation-block" as const,
        operation: "create" as const,
        scope: "resource" as const,
        date: "2027-05-01",
        datePrecision: "day" as const,
        projection: "documented" as const,
        source,
      },
      {
        id: "day-a",
        event: "security-end" as const,
        operation: "invoke" as const,
        scope: "api" as const,
        date: "2027-05-01",
        datePrecision: "day" as const,
        projection: "documented" as const,
        source,
      },
    ],
  };
  const document = timeline(rule.purl, "1.0.0", { asOf: "2027-05-15", rules: [rule] });
  assert.deepEqual(
    document.milestones.map(({ id }) => id.split(":").at(-1)),
    ["day-b", "day-a", "month", "range"],
  );
  assert.equal(statusMap(document)["use/service"], "uncertain");
  assert.equal(statusMap(document)["update/resource"], "uncertain");
  assert.equal(statusMap(document)["create/resource"], "blocked");
  assert.equal(statusMap(document)["invoke/api"], "restricted");

  const original = fixtureRule;
  const revised = {
    ...fixtureRule,
    consequences: fixtureRule.consequences!.map((milestone) =>
      milestone.id === "creation-block" ? { ...milestone, date: "2027-02-20" } : milestone,
    ),
  };
  const before = timeline(original.purl, "1.0.0", { asOf: "2027-02-15", rules: [original] });
  const after = timeline(revised.purl, "1.0.0", { asOf: "2027-02-15", rules: [revised] });
  assert.deepEqual(
    after.milestones.filter(({ id }) => !id.endsWith(":creation-block")),
    before.milestones.filter(({ id }) => !id.endsWith(":creation-block")),
  );
  assert.equal(statusMap(before)["create/resource"], "blocked");
  assert.equal(statusMap(after)["create/resource"], "available");

  const legacyBefore = asOf("2027-02-15", { rules: [original] }).check(original.purl, "1.0.0");
  const legacyAfter = asOf("2027-02-15", { rules: [revised] }).check(revised.purl, "1.0.0");
  const stable = (result: typeof legacyBefore) => {
    const match = result.matches[0]!;
    return {
      status: result.status,
      version: result.version,
      asOf: result.asOf,
      ruleId: match.ruleId,
      event: match.event,
      date: match.date,
      datePrecision: match.datePrecision,
      daysLeft: match.daysLeft,
      replacement: match.replacement,
      sources: match.sources,
    };
  };
  assert.deepEqual(stable(legacyAfter), stable(legacyBefore));
  assert.ok(!("consequences" in (check("pkg:npm/request", "2.88.2", { asOf: "2026-12-16" }).matches[0] ?? {})));
});

test("CLI, MCP and static data expose the same evidence-linked consequences", async () => {
  const output = execFileSync(
    process.execPath,
    [
      join(root, "dist/src/bin.js"),
      "timeline",
      "pkg:generic/aws-lambda-runtime/nodejs22.x",
      "1.0.0",
      "--as-of",
      "2027-08-01",
      "--json",
    ],
    { cwd: root, encoding: "utf8", env: { ...process.env, EBB_OFFLINE: "1" } },
  );
  assert.deepEqual(JSON.parse(output), positive);
  const text = execFileSync(
    process.execPath,
    [
      join(root, "dist/src/bin.js"),
      "timeline",
      "pkg:generic/aws-lambda-runtime/nodejs22.x",
      "1.0.0",
      "--as-of",
      "2027-08-01",
    ],
    { cwd: root, encoding: "utf8", env: { ...process.env, EBB_OFFLINE: "1" } },
  );
  assert.match(text, /deprecation/u);
  assert.match(text, /creation-block/u);
  assert.match(text, /update-block/u);

  const server = new McpServer();
  const response = await server.handleMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "timeline",
      arguments: { purl: "pkg:generic/aws-lambda-runtime/nodejs22.x", version: "1.0.0", as_of: "2027-08-01" },
    },
  });
  const result = response?.result as {
    isError: boolean;
    structuredContent: LifecycleConsequencesDocument & { asOf?: string; dataVersion?: string | null };
  };
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent.milestones, positive.milestones);
  assert.deepEqual(result.structuredContent.operations, positive.operations);
  assert.equal(result.structuredContent.asOf, "2027-08-01");

  const tempRoot = mkdtempSync(join(tmpdir(), "ebb-consequences-static-"));
  try {
    await generateStaticApi({ outDir: tempRoot, createdAt: "2026-11-12T00:00:00.000Z" });
    const files = readdirSync(tempRoot, { recursive: true }) as string[];
    const ruleFile = files.find((file) => file.endsWith("serverless.aws-lambda.nodejs22.x.json"));
    assert.ok(ruleFile, "static rule document exists");
    const staticDocument = JSON.parse(readFileSync(join(tempRoot, ruleFile), "utf8")) as {
      rule: { consequences?: ConsequenceMilestone[] };
    };
    assert.equal(staticDocument.rule.consequences?.length, 3);
    assert.deepEqual(
      staticDocument.rule.consequences?.map(({ event }) => event),
      ["deprecation", "creation-block", "update-block"],
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
