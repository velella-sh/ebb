import assert from "node:assert/strict";
import { test } from "node:test";
import { asOf, check, createEbb } from "../../src/index.js";
import { formatCheckMarkdown } from "../../src/cli/format/markdown.js";
import { formatCheckText } from "../../src/cli/format/text.js";
import { McpServer } from "../../src/mcp/index.js";
import type { McpToolResult } from "../../src/mcp/types.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { readJson } from "../schemas/fixtures.js";

const AS_OF = "2026-12-25";

function rule(
  overrides: Partial<RegistryV2Rule> & Pick<RegistryV2Rule, "id" | "purl" | "vers" | "event">,
): RegistryV2Rule {
  return {
    ecosystem: "npm",
    title: "Synthetic rule",
    summary: "Fixture for the older-line verdict.",
    severity: "high",
    sources: [{ title: "Fixture evidence", url: "https://example.test/policy", accessedAt: "2024-01-01" }],
    provenance: { observedAt: "2024-01-01", reviewedAt: "2024-01-01", reviewer: "fixture", method: "manual" },
    ...overrides,
  };
}

test("a version before the oldest finished line is no-data with a reason and no date", () => {
  const result = check("pkg:npm/electron", "29.0.0", AS_OF);
  assert.deepEqual(
    [result.status, result.matches, result.reason, "coverage" in result],
    ["no-data", [], "before-oldest-line", false],
  );
  assert.equal("date" in result, false);
});

test("the finished-line boundary and versions after it keep their existing verdicts", () => {
  const oldest = check("pkg:npm/electron", "30.0.0", AS_OF);
  assert.equal(oldest.status, "end-of-life");
  assert.equal(oldest.reason, undefined);

  const afterOldest = check("pkg:npm/electron", "35.0.0", AS_OF);
  assert.deepEqual([afterOldest.status, afterOldest.reason], ["ok", undefined]);
});

test("a pre-release that sorts before the finished lower bound is before the line", () => {
  const result = check("pkg:npm/electron", "30.0.0-rc.1", AS_OF);
  assert.deepEqual([result.status, result.reason, result.matches], ["no-data", "before-oldest-line", []]);
});

test("a component with no finished line keeps ok before its lower bound", () => {
  const ebb = createEbb({
    ecosystems: [
      [
        rule({
          id: "example.deprecated",
          purl: "pkg:npm/example",
          vers: "vers:npm/>=2.0.0|<3.0.0",
          event: "deprecated",
        }),
        rule({
          id: "example.active",
          purl: "pkg:npm/example",
          vers: "vers:npm/>=3.0.0|<4.0.0",
          event: "end-of-active-support",
          deadline: "2024-01-01",
        }),
      ],
    ],
  });
  const result = ebb.check("pkg:npm/example", "1.0.0");
  assert.deepEqual([result.status, result.reason, result.matches], ["ok", undefined, []]);
});

test("a finished rule without a finite lower bound prevents the older-line verdict", () => {
  const ebb = createEbb({
    ecosystems: [
      [
        rule({ id: "example.ended", purl: "pkg:npm/example", vers: "vers:npm/<2.0.0", event: "end-of-life" }),
        rule({ id: "example.ended-5", purl: "pkg:npm/example", vers: "vers:npm/>=5.0.0|<6.0.0", event: "end-of-life" }),
      ],
    ],
  });
  assert.equal(ebb.check("pkg:npm/example", "1.0.0").status, "end-of-life");
  const gap = ebb.check("pkg:npm/example", "4.0.0");
  assert.deepEqual([gap.status, gap.reason], ["ok", undefined]);
});

test("the oldest finished line across several rules sets the boundary with the rule scheme", () => {
  const ebb = createEbb({
    ecosystems: [
      [
        rule({
          id: "example.ended-10",
          purl: "pkg:npm/example",
          vers: "vers:npm/>=10.0.0|<11.0.0",
          event: "end-of-life",
        }),
        rule({
          id: "example.ended-2",
          purl: "pkg:npm/example",
          vers: "vers:npm/>=2.0.0|<3.0.0",
          event: "end-of-support",
        }),
        rule({ id: "example.pypi", purl: "pkg:pypi/example", vers: "vers:pypi/>=2.0.0|<3.0.0", event: "removed" }),
      ],
    ],
  });
  assert.equal(ebb.check("pkg:npm/example", "1.9.9").reason, "before-oldest-line");
  const gap = ebb.check("pkg:npm/example", "5.0.0");
  assert.deepEqual([gap.status, gap.reason], ["ok", undefined]);
  const pypiPrerelease = ebb.check("pkg:pypi/example", "2.0.0rc1");
  assert.deepEqual([pypiPrerelease.status, pypiPrerelease.reason], ["no-data", "before-oldest-line"]);
});

test("a scheme with ordered comparison applies the verdict to an exact-build finished line", () => {
  const ebb = createEbb({
    ecosystems: [
      [
        rule({
          id: "example.apk",
          ecosystem: "apk",
          purl: "pkg:apk/alpine/apt",
          vers: "vers:apk/2.9.16-r0",
          event: "end-of-life",
          deadline: "2025-05-01",
        }),
      ],
    ],
  });
  const before = ebb.check("pkg:apk/alpine/apt", "2.9.15-r0");
  assert.deepEqual([before.status, before.reason], ["no-data", "before-oldest-line"]);
  assert.equal(ebb.check("pkg:apk/alpine/apt", "2.9.16-r0").status, "end-of-life");
});

test("asOf applies the older-line verdict using rules visible at the date", () => {
  const result = asOf(AS_OF).check("pkg:npm/electron", "29.0.0");
  assert.deepEqual([result.status, result.reason, result.matches], ["no-data", "before-oldest-line", []]);
});

test("CLI and MCP carry the older-line reason without inventing a date", async () => {
  const result = check("pkg:npm/electron", "29.0.0", AS_OF);
  const text = formatCheckText("pkg:npm/electron", "29.0.0", result);
  assert.match(text, /older than the oldest finished release line/);
  const markdown = formatCheckMarkdown("pkg:npm/electron", "29.0.0", result);
  assert.match(markdown, /older than the oldest finished release line/);

  const server = new McpServer();
  const response = await server.handleMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "check", arguments: { purl: "pkg:npm/electron@29.0.0" } },
  });
  const toolResult = (response as { result: McpToolResult }).result;
  assert.equal(toolResult.isError, false);
  const structured = toolResult.structuredContent as Record<string, unknown>;
  assert.equal(structured.status, "no-data");
  assert.equal(structured.reason, "before-oldest-line");
  assert.match(structured.message as string, /older than the oldest finished release line/);
});

test("the result schema accepts only the documented reason", async () => {
  const { Ajv2020 } = await import("ajv/dist/2020.js");
  const validate = new Ajv2020({ strict: false }).compile(await readJson("schemas/result.v1.schema.json"));
  const base = { schemaVersion: 1, matches: [], version: "1.0.0" };
  assert.ok(validate({ ...base, status: "no-data", reason: "before-oldest-line" }), JSON.stringify(validate.errors));
  assert.equal(validate({ ...base, status: "no-data", reason: "something-else" }), false);
});
